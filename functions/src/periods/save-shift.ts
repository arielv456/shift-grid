// Adding a one-off shift or changing one. After publishing, a change that affects someone assigned
// tells them, and assignments that stop fitting go through first.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  isCalendarDate,
  localDate,
  localTime,
  MAX_HEADCOUNT,
  parseShift,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs, notify, type Acting } from '../lib/acting.ts';
import {
  finish,
  withMember,
  type Answer,
  type Failure,
  type MemberContext,
} from '../lib/callable.ts';
import { shiftParams } from '../lib/outbox.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { readStates, writeStatesMoved, type States } from './assignments.ts';
import { docId, editablePeriod } from './core.ts';
import { periodViolations, type Proposed } from './findings.ts';
import { decideAll, resolutionsInput, type Outcome } from './resolutions.ts';
import { bumpVersion, shiftValues } from './shifts.ts';
import { loadSetup, shiftContext, shiftData, type NewShift, type PeriodAt } from './store.ts';
import { refreshDerived } from './violations.ts';

type Ref = DocumentReference;
type Snap = DocumentSnapshot | undefined;
type Data = NewShift['data'];

const shiftInput = z.object({
  periodId: docId,
  /** Absent = a new one-off shift. */
  shiftId: docId.optional(),
  postId: docId,
  timeCategoryId: docId,
  date: localDate,
  startLocal: localTime,
  endLocal: localTime,
  headcount: z.number().int().min(1).max(MAX_HEADCOUNT),
  note: z.string().trim().max(200).nullable(),
  resolutions: resolutionsInput.optional(),
});
type ShiftInput = z.infer<typeof shiftInput>;
type Code = 'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'OUT_OF_PERIOD' | 'UNKNOWN_ID' | 'INVALID_TIME';

export type SaveShiftAnswer = Answer<Outcome & { shiftId?: string }, Code>;

export const saveShift = withMember('admin', {
  input: shiftInput,
  rateLimit: GENERAL_LIMIT,
  handler: saveShiftAs,
});

/** A shift about to be saved: its period, the shift as stored before (null when new), its new fields. */
type Saving = {
  context: MemberContext;
  at: PeriodAt;
  input: ShiftInput;
  shiftRef: Ref;
  before: ShiftDoc | null;
  data: Data;
};

async function saveShiftAs(context: MemberContext, input: ShiftInput): Promise<SaveShiftAnswer> {
  const prepared = await prepare(context, input);
  if (!prepared.ok) return prepared;
  const { saving } = prepared;
  const decided = await decideFirst(saving);
  if (decided) return decided;
  const { db, org, periodRef, now } = saving.at;
  const answer = await db.runTransaction((transaction) => saveIn(transaction, saving));
  if (answer.ok) await refreshDerived(db, org, periodRef, now);
  return answer;
}

type Prepared = { ok: true; saving: Saving } | Failure<Code>;

async function prepare(context: MemberContext, input: ShiftInput): Promise<Prepared> {
  const editable = await editablePeriod(context, input.periodId);
  if (!editable.ok) return editable;
  const { at } = editable;
  if (!isInside(input.date, at.period)) return { ok: false, code: 'OUT_OF_PERIOD' };
  if (!(await isKnown(at, input))) return { ok: false, code: 'UNKNOWN_ID' };
  const target = await targetOf(at.periodRef, input.shiftId);
  if (!target.ok) return target;
  const { shiftRef, before } = target;
  const data = await dataFor(at, input, before);
  if (data === null) return { ok: false, code: 'INVALID_TIME' };
  return { ok: true, saving: { context, at, input, shiftRef, before, data } };
}

const isInside = (date: string, period: Period): boolean =>
  isCalendarDate(date) && date >= period.startDate && date <= period.endDate;

const isLive = (snap: Snap): boolean => snap?.exists === true && snap.get('archivedAt') === null;

/** The post and the time category exist and are live. */
async function isKnown({ db, org }: PeriodAt, input: ShiftInput): Promise<boolean> {
  const orgRef = db.doc(`orgs/${org.orgId}`);
  const [post, category] = await db.getAll(
    orgRef.collection('posts').doc(input.postId),
    orgRef.collection('categories').doc(input.timeCategoryId),
  );
  return isLive(post) && isLive(category) && category?.get('kind') === 'time';
}

type Target = { ok: true; shiftRef: Ref; before: ShiftDoc | null } | Failure<'NOT_FOUND'>;

async function targetOf(periodRef: Ref, shiftId: string | undefined): Promise<Target> {
  const shifts = periodRef.collection('shifts');
  if (shiftId === undefined) return { ok: true, shiftRef: shifts.doc(), before: null };
  const shiftRef = shifts.doc(shiftId);
  const snap = await shiftRef.get();
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  return { ok: true, shiftRef, before: parseShift(snap.data()) };
}

async function dataFor(
  at: PeriodAt,
  input: ShiftInput,
  before: ShiftDoc | null,
): Promise<Data | null> {
  const setup = await loadSetup(at.db, at.org.orgId);
  const where = shiftContext(at.org, at.periodRef.id, setup, at.period);
  return shiftData(where, { ...input, shiftTypeId: before?.shiftTypeId ?? null });
}

/** People are assigned and the period is published — every assignment the change breaks is decided first. */
async function decideFirst({ context, at, input, shiftRef, before, data }: Saving) {
  if (!before || before.assignments.length === 0 || at.period.status === 'draft') return null;
  const found = await periodViolations(at, {
    shift: { id: shiftRef.id, data: proposedData(data) },
  });
  const isFewer = data.headcount < before.headcount;
  const template = isFewer ? 'shift.removedByAdmin' : 'shift.cancelledByRuleChange';
  return decideAll({ context, periodRef: at.periodRef, found, template }, input.resolutions);
}

const proposedData = (data: Data): NonNullable<Proposed['shift']>['data'] => ({
  ...movedOf(data),
  startsAt: data.startsAt.getTime(),
  endsAt: data.endsAt.getTime(),
  headcount: data.headcount,
  postId: data.postId,
});

/** What a member state keeps of the shift. */
const movedOf = ({ startsAt, endsAt, date, categoryIds }: Data) => ({
  startsAt,
  endsAt,
  date,
  categoryIds,
});

async function saveIn(transaction: Transaction, saving: Saving): Promise<SaveShiftAnswer> {
  const { context, at, shiftRef } = saving;
  const live = await readCurrent(transaction, saving);
  if (!live.ok) return live;
  const { current } = live;
  const states = await readStates(transaction, at.periodRef, current?.assignedMemberIds ?? []);
  await bumpVersion(transaction, at.periodRef);
  const acting = { transaction, context, now: at.now };
  writeShift(acting, saving, current, states);
  auditSave(acting, saving, current);
  const saved = { ok: true, status: 'saved', shiftId: shiftRef.id } as const;
  return finish<SaveShiftAnswer>(transaction, context, saved);
}

type Current = { ok: true; current: ShiftDoc | null } | Failure<'NOT_FOUND'>;

/** The shift as it is now, read in the transaction; a new shift has none. */
async function readCurrent(
  transaction: Transaction,
  { shiftRef, before }: Saving,
): Promise<Current> {
  if (!before) return { ok: true, current: null };
  const snap = await transaction.get(shiftRef);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  return { ok: true, current: parseShift(snap.data()) };
}

function writeShift(acting: Acting, saving: Saving, current: ShiftDoc | null, states: States) {
  if (current === null) {
    acting.transaction.create(saving.shiftRef, saving.data);
  } else {
    updateShift(acting, saving, current, states);
  }
}

function updateShift(acting: Acting, saving: Saving, current: ShiftDoc, states: States): void {
  const { at, shiftRef, data } = saving;
  // The people assigned stay as they are; only the shift's own fields are replaced.
  const fields: Partial<Data> = { ...data };
  delete fields.assignments;
  delete fields.assignedMemberIds;
  acting.transaction.update(shiftRef, fields);
  const { rules } = at.period;
  writeStatesMoved(acting.transaction, states, rules, shiftRef.id, movedOf(data), acting.now);
  if (hasMoved(current, data) && at.period.status !== 'draft') tellMoved(acting, saving, current);
}

/** A new post is a change to the member's shift as much as new hours. */
const hasMoved = (current: ShiftDoc, data: Data): boolean =>
  current.assignedMemberIds.length > 0 &&
  (current.startsAt !== data.startsAt.getTime() ||
    current.endsAt !== data.endsAt.getTime() ||
    current.postId !== data.postId);

/** The assignments stay and each member is told about the new hours. */
function tellMoved(acting: Acting, { at, shiftRef, data }: Saving, current: ShiftDoc): void {
  notify(acting, {
    template: 'shift.moved',
    params: shiftParams(at.periodRef.id, shiftRef.id, data),
    recipients: current.assignedMemberIds,
  });
}

function auditSave(acting: Acting, { at, shiftRef, data }: Saving, current: ShiftDoc | null): void {
  auditAs(acting, {
    action: 'shift.save',
    periodId: at.periodRef.id,
    shiftId: shiftRef.id,
    memberIds: current?.assignedMemberIds ?? [],
    params: { isNew: current === null },
    ...(current ? { before: shiftValues(current) } : {}),
    after: shiftValues(data),
  });
}
