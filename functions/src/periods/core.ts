// What creating, editing and moving a period along share: finding its neighbours, the stored
// shape of a new draft, a published period's status and the moment the dispatcher is next needed, and the
// members a notice to "the admins" or "active members" goes to.
import type { DocumentReference, Firestore, Query, Transaction } from 'firebase-admin/firestore';
import {
  nextTransitionAt,
  parseAccess,
  parsePeriod,
  publishedStatusAt,
  recurrenceInstant,
  type Period,
  type PeriodStatus,
  type Recurrence,
  type RuleSet,
  type Stage,
} from '@shift-grid/rules';
import { z } from 'zod';
import type { Failure, MemberContext } from '../lib/callable.ts';
import { MAX_MEMBERS, type PeriodAt } from './store.ts';

export const docId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
/** The actor of something the dispatcher does. */
export const SYSTEM = 'system';

type Ref = DocumentReference;
type Neighbour = { ref: Ref; period: Period } | null;
export type Neighbours = { hasOverlap: boolean; prev: Neighbour; next: Neighbour };

async function closestTo(transaction: Transaction, query: Query): Promise<Neighbour> {
  const doc = (await transaction.get(query.limit(1))).docs[0];
  return doc ? { ref: doc.ref, period: parsePeriod(doc.data()) } : null;
}

/**
 * The periods right before and right after a range of dates, and whether any period shares a date with it
 * Periods never overlap, so the first one ending on or after the range's start is the only one
 * that could.
 */
export async function neighbours(
  transaction: Transaction,
  orgRef: Ref,
  range: { startDate: string; endDate: string },
): Promise<Neighbours> {
  const periods = orgRef.collection('periods');
  const after = periods.where('endDate', '>=', range.startDate).orderBy('endDate');
  const before = periods.where('endDate', '<', range.startDate).orderBy('endDate', 'desc');
  const [next, prev] = await Promise.all([
    closestTo(transaction, after),
    closestTo(transaction, before),
  ]);
  return { hasOverlap: next !== null && next.period.startDate <= range.endDate, prev, next };
}

export type NewPeriod = {
  orgId: string;
  name: string;
  startDate: string;
  endDate: string;
  createdBy: string;
  now: number;
  rules: RuleSet;
  stages: Stage[];
  recurrence: Recurrence | null;
};

type StoredStage = Omit<Stage, 'startsAt' | 'endsAt'> & { startsAt: Date; endsAt: Date };

/** Stages as stored: their instants as Timestamps. */
export const storedStages = (stages: Stage[]): StoredStage[] =>
  stages.map((item) => ({
    ...item,
    startsAt: new Date(item.startsAt),
    endsAt: new Date(item.endsAt),
  }));

/** The fields every new draft starts with. */
const DRAFT_START = {
  status: 'draft',
  publishedAt: null,
  closedAt: null,
  configVersion: 0,
  feasibilityOk: false,
  recurredAt: null,
  nextTransitionAt: null,
  places: 0,
  taken: 0,
} as const;

const draftDoc = (input: NewPeriod, around: Neighbours) => ({
  v: 1,
  ...DRAFT_START,
  orgId: input.orgId,
  name: input.name,
  startDate: input.startDate,
  endDate: input.endDate,
  createdAt: new Date(input.now),
  createdBy: input.createdBy,
  rules: input.rules,
  stages: storedStages(input.stages),
  recurrence: input.recurrence,
  nextPeriodId: around.next?.ref.id ?? null,
  prevPeriodId: around.prev?.ref.id ?? null,
});

/** Creates a draft between its neighbours and links the three (`prevPeriodId`, `nextPeriodId`). */
export function createDraft(
  transaction: Transaction,
  periodRef: Ref,
  input: NewPeriod,
  around: Neighbours,
): void {
  transaction.create(periodRef, draftDoc(input, around));
  if (around.prev) transaction.update(around.prev.ref, { nextPeriodId: periodRef.id });
  if (around.next) transaction.update(around.next.ref, { prevPeriodId: periodRef.id });
}

type Dispatched = Pick<Period, 'endDate' | 'stages' | 'recurrence' | 'recurredAt'>;

/** True while a recurring period still has to make its successor. */
export function isSuccessorDue(period: Dispatched, timeZone: string, now: number): boolean {
  return (
    period.recurrence?.enabled === true &&
    period.recurredAt === null &&
    now >= recurrenceInstant(period, period.recurrence.createDaysBefore, timeZone)
  );
}

/** `nextTransitionAt` of a published period. A successor that is already due is due now. */
function transitionOf(period: Dispatched, timeZone: string, now: number): Date | null {
  if (isSuccessorDue(period, timeZone, now)) return new Date(now);
  const isWaiting = period.recurrence?.enabled === true && period.recurredAt === null;
  const recurrenceDaysBefore = isWaiting ? (period.recurrence?.createDaysBefore ?? null) : null;
  const { endDate, stages } = period;
  const next = nextTransitionAt({ endDate, stages, recurrenceDaysBefore }, timeZone, now);
  return next === null ? null : new Date(next);
}

export type StatusFields = {
  status: PeriodStatus;
  nextTransitionAt: Date | null;
  closedAt: Date | null;
};

/** The status a published period has by the clock, when it is next due, and when it closed. */
export function statusFields(period: Period, timeZone: string, now: number): StatusFields {
  const status = publishedStatusAt(period, timeZone, now);
  const hasEnded = status === 'closed' || status === 'archived';
  return {
    status,
    nextTransitionAt: transitionOf(period, timeZone, now),
    closedAt: hasEnded ? new Date(period.closedAt ?? now) : null,
  };
}

export type Editable = { ok: true; at: PeriodAt } | Failure<'NOT_FOUND' | 'PERIOD_ARCHIVED'>;

/** The caller's period as read now, unless it is missing or archived (read-only). */
export async function editablePeriod(context: MemberContext, periodId: string): Promise<Editable> {
  const { db } = context.deps;
  const now = context.deps.now();
  const periodRef = db.doc(`orgs/${context.orgId}/periods/${periodId}`);
  const snap = await periodRef.get();
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(snap.data());
  if (period.status === 'archived') return { ok: false, code: 'PERIOD_ARCHIVED' };
  return { ok: true, at: { db, org: context.org, periodRef, now, period } };
}

const activeAccess = (db: Firestore, orgId: string): Query =>
  db.collection(`orgs/${orgId}/access`).where('status', '==', 'active');

async function memberIdsOf(query: Query): Promise<string[]> {
  const snap = await query.limit(MAX_MEMBERS).get();
  return snap.docs.map((doc) => parseAccess(doc.data()).memberId);
}

/** The member IDs of the org's active admins, for notices to "the admins". */
export const adminMemberIds = (db: Firestore, orgId: string): Promise<string[]> =>
  memberIdsOf(activeAccess(db, orgId).where('role', '==', 'admin'));

/** The member IDs of everyone active in the org, admins included, for notices to "active members". */
export const activeMemberIds = (db: Firestore, orgId: string): Promise<string[]> =>
  memberIdsOf(activeAccess(db, orgId));
