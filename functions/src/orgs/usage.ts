// The super-admin's usage snapshot: once a night the dispatcher reads what it needs from every
// org, counts it with `buildUsageSnapshot` (packages/rules) and stores numbers and dates only in
// `platform/stats/daily/{date}`. Nothing here is shown to anyone but the super-admin, and no name, uid or
// member ID is stored. One org that can't be read is left out of that night's snapshot, not the rest.
import {
  FieldPath,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import {
  addDays,
  buildUsageSnapshot,
  firstPickMinutes,
  instantOf,
  parseAudit,
  parseDraft,
  parseInvite,
  parseMember,
  parseMemberState,
  parseOrg,
  parseOutbox,
  parsePeriod,
  parseShift,
  parseSwap,
  parseUser,
  RECENT_DAYS,
  USAGE_WINDOW_DAYS,
  wallClock,
  type Instant,
  type LocalDate,
  type OrgUsageInput,
  type UsageDaily,
} from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { isNightlyDue, recordStep } from '../lib/dispatcher-state.ts';
import { errorKind } from '../lib/error-kind.ts';

const DAY_MS = 86_400_000;
/** Read budget, like the org list (MAX_ORGS_LISTED) and the integrity check. */
const MAX_ORGS = 200;
const MAX_PER_QUERY = 500;
/** The audit entries searched for the last admin action. */
const RECENT_AUDIT = 50;
/** Snapshots are kept 13 months. */
const KEEP_DAYS = 396;
const MAX_PRUNED = 100;

type Ref = DocumentReference;
/** One org's raw numbers for `buildUsageSnapshot`, plus its failed notifications. */
type Usage = { input: OrgUsageInput; failed: number };
type Member = ReturnType<typeof parseMember> & { id: string };

/** The shifts of one period, each with its assignments, read once and shared by the counts that need them. */
async function shiftsOf(periodRef: Ref) {
  const snap = await periodRef.collection('shifts').limit(MAX_PER_QUERY).get();
  return snap.docs.map((doc) => parseShift(doc.data()));
}

async function activePeriodShifts(orgRef: Ref): Promise<OrgUsageInput['activePeriodShifts']> {
  const active = await orgRef.collection('periods').where('status', '==', 'active').limit(1).get();
  const period = active.docs[0];
  if (period === undefined) return null;
  const shifts = await shiftsOf(period.ref);
  return shifts.map((shift) => ({
    headcount: shift.headcount,
    assigned: shift.assignments.length,
  }));
}

/** Periods published in the window: how many, how many used a published auto-assign draft, first picks. */
async function publishedPeriods(orgRef: Ref, from: Instant, to: Instant) {
  const snap = await orgRef
    .collection('periods')
    .where('publishedAt', '>=', new Date(from))
    .limit(MAX_PER_QUERY)
    .get();
  const picks: Picks[] = [];
  for (const doc of snap.docs) picks.push(await periodPicks(doc, from, to));
  return {
    periodsPublished: snap.size,
    periodsWithAuto: picks.filter((pick) => pick.hasAuto).length,
    firstPickMinutes: picks.flatMap((pick) => pick.minutes),
  };
}

type Picks = { hasAuto: boolean; minutes: number[] };

async function periodPicks(doc: QueryDocumentSnapshot, from: Instant, to: Instant): Promise<Picks> {
  const period = parsePeriod(doc.data());
  const [drafts, shifts] = await Promise.all([
    doc.ref.collection('drafts').where('status', '==', 'published').limit(1).get(),
    shiftsOf(doc.ref),
  ]);
  const hasAuto = drafts.docs.some((draft) => parseDraft(draft.data()).status === 'published');
  const assignments = shifts.flatMap((shift) => shift.assignments);
  return { hasAuto, minutes: firstPickMinutes(period.stages, assignments, from, to) };
}

async function closedPeriodStates(orgRef: Ref, from: Instant): Promise<boolean[]> {
  const snap = await orgRef
    .collection('periods')
    .where('closedAt', '>=', new Date(from))
    .limit(MAX_PER_QUERY)
    .get();
  const states = await Promise.all(
    snap.docs.map((doc) => doc.ref.collection('memberStates').limit(MAX_PER_QUERY).get()),
  );
  return states.flatMap((set) => set.docs.map((doc) => parseMemberState(doc.data()).complete));
}

async function lastAdminActionAt(orgRef: Ref, adminIds: ReadonlySet<string>) {
  const snap = await orgRef.collection('audit').orderBy('at', 'desc').limit(RECENT_AUDIT).get();
  for (const doc of snap.docs) {
    const event = parseAudit(doc.data());
    if (event.actorMemberId !== null && adminIds.has(event.actorMemberId)) return event.at;
  }
  return null;
}

async function selfCancels(orgRef: Ref, from: Instant): Promise<number> {
  const snap = await orgRef
    .collection('audit')
    .where('action', '==', 'assignment.remove')
    .where('at', '>=', new Date(from))
    .orderBy('at', 'desc')
    .limit(MAX_PER_QUERY)
    .get();
  return snap.docs.filter((doc) => parseAudit(doc.data()).params.reason === 'self').length;
}

async function failedNotifications(orgRef: Ref, from: Instant): Promise<number> {
  const snap = await orgRef
    .collection('outbox')
    .where('status', '==', 'failed')
    .limit(MAX_PER_QUERY)
    .get();
  return snap.docs.filter((doc) => parseOutbox(doc.data()).sendAt >= from).length;
}

async function membersOf(orgRef: Ref): Promise<Member[]> {
  const snap = await orgRef
    .collection('members')
    .where('status', 'in', ['active', 'pending'])
    .limit(MAX_PER_QUERY)
    .get();
  return snap.docs.map((doc) => ({ id: doc.id, ...parseMember(doc.data()) }));
}

async function swapsSince(orgRef: Ref, from: Instant): Promise<OrgUsageInput['swaps']> {
  const snap = await orgRef
    .collection('swaps')
    .where('createdAt', '>=', new Date(from))
    .limit(MAX_PER_QUERY)
    .get();
  return snap.docs.map((doc) => {
    const swap = parseSwap(doc.data());
    return { createdAt: swap.createdAt, status: swap.status };
  });
}

async function invitesSince(orgRef: Ref, from: Instant): Promise<OrgUsageInput['invites']> {
  const snap = await orgRef
    .collection('invites')
    .where('createdAt', '>=', new Date(from))
    .limit(MAX_PER_QUERY)
    .get();
  return snap.docs.map((doc) => {
    const invite = parseInvite(doc.data());
    return { createdAt: invite.createdAt, kind: invite.kind, uses: invite.uses };
  });
}

const adminIdsOf = (members: Member[]): Set<string> =>
  new Set(
    members
      .filter((member) => member.role === 'admin' && member.status === 'active')
      .map((member) => member.id),
  );

/** Who is in the org: its status, members, recent swaps and invites, and which members are admins. */
async function peopleOf(orgRef: Ref, swapsFrom: Instant, from: Instant) {
  const org = parseOrg((await orgRef.get()).data());
  const [members, swaps, invites] = await Promise.all([
    membersOf(orgRef),
    swapsSince(orgRef, swapsFrom),
    invitesSince(orgRef, from),
  ]);
  const people = members.map(({ uid, role, status }) => ({ uid, role, status }));
  return { status: org.status, members: people, swaps, invites, adminIds: adminIdsOf(members) };
}

/** The periods' side: the active period's staffing, what was published and how closed periods ended. */
async function periodCounts(orgRef: Ref, now: Instant, from: Instant) {
  const [shifts, published, states] = await Promise.all([
    activePeriodShifts(orgRef),
    publishedPeriods(orgRef, from, now),
    closedPeriodStates(orgRef, from),
  ]);
  return { activePeriodShifts: shifts, closedPeriodStates: states, ...published };
}

/** The audit log's side: the admins' last action and the self-cancels in the window. */
async function auditCounts(orgRef: Ref, from: Instant, adminIds: ReadonlySet<string>) {
  const [lastAdmin, cancels] = await Promise.all([
    lastAdminActionAt(orgRef, adminIds),
    selfCancels(orgRef, from),
  ]);
  return { lastAdminActionAt: lastAdmin, selfCancels: cancels };
}

/** One org's raw numbers for `buildUsageSnapshot`, plus its failed notifications. */
export async function readOrgUsage(orgRef: Ref, now: Instant, monthStart: Instant): Promise<Usage> {
  const from = now - USAGE_WINDOW_DAYS * DAY_MS;
  const { adminIds, ...people } = await peopleOf(orgRef, Math.min(monthStart, from), from);
  const [periods, audit, failed] = await Promise.all([
    periodCounts(orgRef, now, from),
    auditCounts(orgRef, from, adminIds),
    failedNotifications(orgRef, now - RECENT_DAYS * DAY_MS),
  ]);
  return { input: { orgId: orgRef.id, ...people, ...periods, ...audit }, failed };
}

async function activeDates(db: Firestore, since: LocalDate): Promise<Map<string, LocalDate>> {
  const snap = await db.collection('users').where('lastActiveDate', '>=', since).get();
  const dates = new Map<string, LocalDate>();
  for (const doc of snap.docs) {
    const date = parseUser(doc.data()).lastActiveDate;
    if (date !== null) dates.set(doc.id, date);
  }
  return dates;
}

/** Deletes snapshots older than 13 months, a bounded batch a night. */
async function prune(db: Firestore, date: LocalDate): Promise<void> {
  const old = await db
    .collection('platform/stats/daily')
    .where(FieldPath.documentId(), '<', addDays(date, -KEEP_DAYS))
    .limit(MAX_PRUNED)
    .get();
  if (old.empty) return;
  const batch = db.batch();
  for (const doc of old.docs) batch.delete(doc.ref);
  await batch.commit();
}

/** Every org's numbers for the day, and who was active; an org that can't be read is left out, not the rest. */
async function readAllUsage(db: Firestore, now: Instant, date: LocalDate) {
  const monthStart = instantOf(`${date.slice(0, 8)}01`, '00:00', 'UTC');
  const orgsSnap = await db.collection('orgs').limit(MAX_ORGS).get();
  const orgs: OrgUsageInput[] = [];
  let failedNotifications7 = 0;
  for (const doc of orgsSnap.docs) {
    const usage = await usageOrSkip(doc.ref, now, monthStart);
    if (usage === null) continue;
    orgs.push(usage.input);
    failedNotifications7 += usage.failed;
  }
  const since = addDays(date, 1 - USAGE_WINDOW_DAYS);
  return { orgs, failedNotifications7, activeDates: await activeDates(db, since) };
}

async function usageOrSkip(orgRef: Ref, now: Instant, monthStart: Instant): Promise<Usage | null> {
  try {
    return await readOrgUsage(orgRef, now, monthStart);
  } catch (error) {
    logger.error('usage stats: org skipped', { orgId: orgRef.id, error: errorKind(error) });
    return null;
  }
}

async function storeSnapshot(
  db: Firestore,
  snapshot: UsageDaily,
  statsDate: LocalDate,
  now: Instant,
) {
  await db
    .doc(`platform/stats/daily/${snapshot.date}`)
    .set({ ...snapshot, computedAt: new Date(now) });
  await recordStep(db, { statsDate });
  await prune(db, snapshot.date);
}

/**
 * Once a night (the UTC date, stored as `statsDate` in `platform/dispatcher`): the snapshot for the
 * UTC day before. `integrityMismatches` is what the integrity check found in the same run, or `null`.
 */
export async function runUsageStats(
  db: Firestore,
  now: Instant,
  integrityMismatches: number | null,
): Promise<UsageDaily | null> {
  const clock = wallClock(now, 'UTC');
  if (!(await isNightlyDue(db, clock, 'statsDate'))) return null;
  const date = addDays(clock.date, -1);
  const usage = await readAllUsage(db, now, date);
  const snapshot = buildUsageSnapshot({ date, now, ...usage, integrityMismatches });
  await storeSnapshot(db, snapshot, clock.date, now);
  return snapshot;
}
