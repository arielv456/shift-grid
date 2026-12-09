// Creating and deleting a period, and the admin's call that publishes it (publish.ts).
// Editing lives in edit.ts, overrides.ts, save-shift.ts and shifts.ts.
import type { CollectionReference, DocumentReference, Transaction } from 'firebase-admin/firestore';
import {
  daysBetween,
  isCalendarDate,
  localDate,
  name,
  parsePeriod,
  shiftByLocalDays,
  type Period,
  type Stage,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, type Acting } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { createDraft, docId, neighbours, SYSTEM, type NewPeriod } from './core.ts';
import { publishDraft, type PublishCode, type PublishResult } from './publish.ts';
import { addMissingShifts, MAX_PERIOD_DAYS, type DateRange } from './store.ts';
import { refreshDerived } from './violations.ts';

type Ref = DocumentReference;

const createInput = z.object({
  name,
  startDate: localDate,
  endDate: localDate,
  /** Take the previous period's stages, moved to the same weekday and hour. */
  copyStages: z.boolean(),
});
type CreateInput = z.infer<typeof createInput>;

export type CreatePeriodAnswer = Answer<{ periodId: string }, 'INVALID_DATES' | 'OVERLAP'>;

export const createPeriod = withMember('admin', {
  input: createInput,
  rateLimit: GENERAL_LIMIT,
  handler: createPeriodAs,
});

async function createPeriodAs(
  context: MemberContext,
  input: CreateInput,
): Promise<CreatePeriodAnswer> {
  if (!isRange(input)) return { ok: false, code: 'INVALID_DATES' };
  const { db } = context.deps;
  const periodRef = db.collection(`orgs/${context.orgId}/periods`).doc();
  const creating = { context, input, periodRef };
  const answer = await db.runTransaction((transaction) => createIn(transaction, creating));
  // Outside the transaction: both steps only add what is missing, and "generate" in the editor repeats them.
  if (answer.ok) await fillNew(context, periodRef, input);
  return answer;
}

const isRange = ({ startDate, endDate }: DateRange): boolean =>
  isCalendarDate(startDate) &&
  isCalendarDate(endDate) &&
  startDate <= endDate &&
  daysBetween(startDate, endDate) < MAX_PERIOD_DAYS;

type Creating = { context: MemberContext; input: CreateInput; periodRef: Ref };

async function createIn(transaction: Transaction, creating: Creating): Promise<CreatePeriodAnswer> {
  const { context, input, periodRef } = creating;
  const orgRef = context.deps.db.doc(`orgs/${context.orgId}`);
  const around = await neighbours(transaction, orgRef, input);
  // Periods of one org never share a date.
  if (around.hasOverlap) return { ok: false, code: 'OVERLAP' };
  const previous = input.copyStages ? around.prev?.period : undefined;
  const stages = previous ? copiedStages(previous, input.startDate, context.org.timezone) : [];
  createDraft(transaction, periodRef, newPeriodOf(context, input, stages), around);
  auditCreate(actingIn(transaction, context), creating, previous !== undefined);
  return finish(transaction, context, { ok: true, periodId: periodRef.id });
}

/** The previous period's stages, moved by whole local days to the new period's start. */
function copiedStages(previous: Period, startDate: string, timeZone: string): Stage[] {
  const days = daysBetween(previous.startDate, startDate);
  return previous.stages.map((stage) => ({
    ...stage,
    startsAt: shiftByLocalDays(stage.startsAt, days, timeZone),
    endsAt: shiftByLocalDays(stage.endsAt, days, timeZone),
  }));
}

const newPeriodOf = (context: MemberContext, input: CreateInput, stages: Stage[]): NewPeriod => ({
  orgId: context.orgId,
  name: input.name,
  startDate: input.startDate,
  endDate: input.endDate,
  createdBy: context.caller.uid,
  now: context.deps.now(),
  rules: context.org.defaultRules,
  stages,
  recurrence: null,
});

function auditCreate(acting: Acting, { input, periodRef }: Creating, isCopied: boolean): void {
  const { startDate, endDate } = input;
  auditAs(acting, {
    action: 'period.create',
    periodId: periodRef.id,
    params: { startDate, endDate, copiedStages: isCopied },
  });
}

async function fillNew(
  { deps, org }: MemberContext,
  periodRef: Ref,
  range: DateRange,
): Promise<void> {
  await addMissingShifts(periodRef, org, range);
  await refreshDerived(deps.db, org, periodRef, deps.now());
}

const periodInput = z.object({ periodId: docId });
type PeriodInput = z.infer<typeof periodInput>;

export type DeletePeriodAnswer = Answer<object, 'NOT_FOUND' | 'NOT_DRAFT'>;

/** Only a draft can be deleted: nothing in it was ever shown to members. */
export const deletePeriod = withMember('admin', {
  input: periodInput,
  rateLimit: GENERAL_LIMIT,
  handler: deletePeriodAs,
});

async function deletePeriodAs(
  context: MemberContext,
  input: PeriodInput,
): Promise<DeletePeriodAnswer> {
  const { db } = context.deps;
  const periodRef = db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const answer = await db.runTransaction((transaction) =>
    deleteIn(actingIn(transaction, context), periodRef),
  );
  // The shifts and admin documents under the draft. Safe to repeat; nobody can read them meanwhile.
  if (answer.ok) await db.recursiveDelete(periodRef);
  return answer;
}

async function deleteIn(acting: Acting, periodRef: Ref): Promise<DeletePeriodAnswer> {
  const { transaction, context } = acting;
  const snap = await transaction.get(periodRef);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(snap.data());
  if (period.status !== 'draft') return { ok: false, code: 'NOT_DRAFT' };
  await unlinkNeighbours(transaction, periodRef.parent, period);
  transaction.delete(periodRef);
  const params = { startDate: period.startDate, endDate: period.endDate };
  auditAs(acting, { action: 'period.delete', periodId: periodRef.id, params });
  return finish(transaction, context, { ok: true });
}

/** Links the periods on either side to each other; reads before it writes, as a transaction must. */
async function unlinkNeighbours(
  transaction: Transaction,
  periods: CollectionReference,
  period: Period,
): Promise<void> {
  const prevRef = period.prevPeriodId === null ? null : periods.doc(period.prevPeriodId);
  const prevSnap = prevRef ? await transaction.get(prevRef) : null;
  if (prevRef && prevSnap?.exists === true) {
    const stopped = stopRecurrence(period, parsePeriod(prevSnap.data()));
    transaction.update(prevRef, { nextPeriodId: period.nextPeriodId, ...stopped });
  }
  if (period.nextPeriodId !== null) {
    transaction.update(periods.doc(period.nextPeriodId), { prevPeriodId: period.prevPeriodId });
  }
}

/** Deleting the draft a recurring period made stops the recurrence; it is not made again. */
const stopRecurrence = (period: Period, previous: Period) =>
  period.createdBy === SYSTEM && previous.recurrence?.enabled === true
    ? { 'recurrence.enabled': false }
    : {};

export type PublishPeriodAnswer = Answer<object, PublishCode>;

export const publishPeriod = withMember('admin', {
  input: periodInput,
  rateLimit: GENERAL_LIMIT,
  handler: publishAs,
});

async function publishAs(context: MemberContext, input: PeriodInput): Promise<PublishPeriodAnswer> {
  const { deps, org } = context;
  const periodRef = deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const actor = { uid: context.caller.uid, memberId: context.memberId };
  const record = (transaction: Transaction, result: PublishResult): void => {
    finish(transaction, context, result);
  };
  const answer = await publishDraft(deps.db, org, periodRef, deps.now(), actor, record);
  if (answer.ok) await refreshDerived(deps.db, org, periodRef, deps.now());
  return answer;
}
