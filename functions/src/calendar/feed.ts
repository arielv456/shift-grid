// The personal calendar feed, `{SITE_ORIGIN}/cal/{token}.ics`: the user's assignments from a month back
// onward, in every org where they are an active member of an active org; draft periods left out. A
// cancelled assignment is simply gone. No other member's name or phone is in the file.
import '../global-options.ts';
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  buildIcs,
  calendarShiftName,
  memberShiftEvents,
  PUBLISHED_STATUSES,
  parseAccess,
  parseCalendarFeed,
  parseCalToken,
  parseOrg,
  parseShift,
  type CalendarEvent,
  type Org,
  type ShiftDoc,
} from '@shift-grid/rules';
import { ICS_UID_DOMAIN } from '../config.ts';
import { format } from '../i18n/messages.ts';
import { errorKind } from '../lib/error-kind.ts';
import { takeFromRateLimit } from '../lib/rate-limit.ts';
import { hashToken, isToken } from '../lib/tokens.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A month back, so last week's shifts stay in the calendar. */
const LOOK_BACK_MS = 31 * DAY_MS;
const MAX_ORGS = 20;
const MAX_SHIFTS = 500;
/** 60 requests an hour per token; calendar apps poll every few hours. */
const FEED_LIMIT = { max: 60, windowMs: 60 * 60 * 1000 };
const PATH = /^\/cal\/([^/]+)\.ics$/;

export type FeedResponse = {
  status: 200 | 404 | 429;
  body: string;
  headers: Record<string, string>;
};

const notFound: FeedResponse = { status: 404, body: '', headers: { 'Cache-Control': 'no-store' } };
const tooMany: FeedResponse = {
  status: 429,
  body: '',
  headers: { 'Retry-After': '3600', 'Cache-Control': 'no-store' },
};
const PUBLISHED: ReadonlySet<unknown> = new Set(PUBLISHED_STATUSES);

/** One member in one org, from one instant onward. */
type Feeding = { db: Firestore; org: Org; memberId: string; from: number };

type MemberShift = { id: string; periodId: string; shift: ShiftDoc };

/** The member's shifts in the org from `from` onward, in published periods only (a draft is the admins'). */
async function publishedShifts(feeding: Feeding): Promise<MemberShift[]> {
  const shifts = await memberShifts(feeding);
  const periodIds = [...new Set(shifts.map(({ periodId }) => periodId))];
  const published = await publishedPeriods(feeding, periodIds);
  return shifts.filter(({ periodId }) => published.has(periodId));
}

async function memberShifts(feeding: Feeding): Promise<MemberShift[]> {
  const { db, org, memberId, from } = feeding;
  const snap = await db
    .collectionGroup('shifts')
    .where('orgId', '==', org.orgId)
    .where('assignedMemberIds', 'array-contains', memberId)
    .where('startsAt', '>=', new Date(from))
    .orderBy('startsAt')
    .limit(MAX_SHIFTS)
    .get();
  // The path must agree with the stored org; the period is the one in the path, not in the data.
  const inOrg = snap.docs.filter((doc) => doc.ref.parent.parent?.parent.parent?.id === org.orgId);
  return inOrg.map(memberShiftOf);
}

const memberShiftOf = (doc: QueryDocumentSnapshot): MemberShift => ({
  id: doc.id,
  periodId: doc.ref.parent.parent?.id ?? '',
  shift: parseShift(doc.data()),
});

/**
 * An allow-list of published statuses, never "not draft" — a period with a missing or unknown
 * status stays out of a file anyone holding the link can read.
 */
async function publishedPeriods({ db, org }: Feeding, periodIds: string[]): Promise<Set<string>> {
  if (periodIds.length === 0) return new Set();
  const periods = await db.getAll(
    ...periodIds.map((id) => db.doc(`orgs/${org.orgId}/periods/${id}`)),
  );
  const isPublished = periods.filter((snap) => snap.exists && PUBLISHED.has(snap.get('status')));
  return new Set(isPublished.map((snap) => snap.id));
}

type NameOf = (path: string | null) => Promise<string | null>;

/** Reads a document's `name`, each path once. */
function namesIn(db: Firestore): NameOf {
  const names = new Map<string, string | null>();
  return async (path) => {
    if (path === null) return null;
    if (!names.has(path)) names.set(path, await nameAt(db, path));
    return names.get(path) ?? null;
  };
}

async function nameAt(db: Firestore, path: string): Promise<string | null> {
  const value: unknown = (await db.doc(path).get()).get('name');
  return typeof value === 'string' ? value : null;
}

/** The events of one org: its member's assignments in published periods from `from` onward. */
async function orgEvents(feeding: Feeding): Promise<CalendarEvent[]> {
  const shifts = await publishedShifts(feeding);
  const nameOf = namesIn(feeding.db);
  const events: CalendarEvent[] = [];
  // One shift at a time: the names read for one are kept for the next.
  for (const item of shifts) events.push(...(await shiftEvents(feeding, item, nameOf)));
  return events;
}

async function shiftEvents(feeding: Feeding, item: MemberShift, nameOf: NameOf): Promise<Events> {
  const { org, memberId } = feeding;
  const { id: shiftId, shift } = item;
  const base = `orgs/${org.orgId}`;
  const post = (await nameOf(`${base}/posts/${shift.postId}`)) ?? '';
  const name = calendarShiftName(shift, await shiftNames(base, shift, nameOf));
  const title = format('calendar.title', { org: org.name, shift: name, post });
  const event = { orgId: org.orgId, shiftId, shift, memberId };
  return memberShiftEvents({ ...event, title, location: post, timeZone: org.timezone });
}

type Events = CalendarEvent[];

/** The shift's type and time category names, when it has them. */
async function shiftNames(base: string, shift: ShiftDoc, nameOf: NameOf) {
  const { shiftTypeId, timeCategoryId } = shift;
  const typeName = await nameOf(shiftTypeId === null ? null : `${base}/shiftTypes/${shiftTypeId}`);
  const categoryPath = timeCategoryId === null ? null : `${base}/categories/${timeCategoryId}`;
  return { typeName, categoryName: await nameOf(categoryPath) };
}

type Membership = { org: Org; memberId: string };

/** The orgs where the user is an active member of an active org, with their member ID there. */
async function activeMemberships(db: Firestore, uid: string): Promise<Membership[]> {
  const memberships = await db
    .collection(`users/${uid}/memberships`)
    .where('status', '==', 'active')
    .limit(MAX_ORGS)
    .get();
  const found: Membership[] = [];
  for (const membership of memberships.docs) {
    const active = await activeIn(db, uid, membership.id);
    if (active) found.push(active);
  }
  return found;
}

/** The membership is a copy for the user's list; `access` and the org decide. */
async function activeIn(db: Firestore, uid: string, orgId: string): Promise<Membership | null> {
  const [orgSnap, accessSnap] = await db.getAll(
    db.doc(`orgs/${orgId}`),
    db.doc(`orgs/${orgId}/access/${uid}`),
  );
  if (orgSnap?.exists !== true || accessSnap?.exists !== true) return null;
  const org = parseOrg(orgSnap.data());
  const access = parseAccess(accessSnap.data());
  return org.status === 'active' && access.status === 'active'
    ? { org, memberId: access.memberId }
    : null;
}

/** The user the token in the path belongs to, while it is their current link. */
async function feedOwner(
  db: Firestore,
  path: string,
): Promise<{ uid: string; tokenHash: string } | null> {
  const token = PATH.exec(path)?.[1];
  if (token === undefined || !isToken(token)) return null;
  const tokenHash = hashToken(token);
  const lookup = await db.doc(`calTokens/${tokenHash}`).get();
  if (!lookup.exists) return null;
  const { uid } = parseCalToken(lookup.data());
  // A replaced link is gone even if its lookup were left behind.
  const current = await db.doc(`users/${uid}/calendarFeed/current`).get();
  if (!current.exists || parseCalendarFeed(current.data()).tokenHash !== tokenHash) return null;
  return { uid, tokenHash };
}

/** Answers one feed request; `path` is the request path, `now` the clock. */
export async function serveFeed(db: Firestore, path: string, now: number): Promise<FeedResponse> {
  const owner = await feedOwner(db, path);
  if (owner === null) return notFound;
  const limit = { bucket: `cal-${owner.tokenHash.slice(0, 16)}`, ...FEED_LIMIT };
  if (!(await takeFromRateLimit(db, owner.uid, limit, now))) return tooMany;
  const memberships = await activeMemberships(db, owner.uid);
  const from = now - LOOK_BACK_MS;
  const events = await Promise.all(memberships.map((item) => orgEvents({ db, ...item, from })));
  return feedOf(events.flat(), now);
}

const feedOf = (events: CalendarEvent[], now: number): FeedResponse => ({
  status: 200,
  body: buildIcs({ events, uidDomain: ICS_UID_DOMAIN, now, calendarName: format('calendar.name') }),
  headers: {
    'Content-Type': 'text/calendar; charset=utf-8',
    // 15 minutes. Private: the file is one person's, so no shared cache keeps it.
    'Cache-Control': 'private, max-age=900',
  },
});

export const logFeedError = (error: unknown): void => {
  // Never the path: it holds the token.
  logger.error('calendar feed failed', { kind: errorKind(error) });
};
