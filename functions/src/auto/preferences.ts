// A member marks a shift while a `preferences` stage runs: `prefer`, `can` (the default, so it is
// stored as no mark) or `cannot`. Saved on every tap; the marks are the member's and the admins' only
// are read by auto-assign and assign nobody, so there is nothing to notify or audit.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parsePeriod, parsePreferences, PREFERENCE_MARKS, stageAt } from '@shift-grid/rules';
import { z } from 'zod';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { recordedTransaction, type Snaps } from '../lib/contention.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';

export type SavePreferenceAnswer = { ok: true } | Failure<'NOT_FOUND' | 'PERIOD_CLOSED' | Refusal>;

/** Saves one mark while a `preferences` stage runs; `can` is stored as no mark. */
function mark(transaction: Transaction, scope: Marking, snaps: Snaps): SavePreferenceAnswer {
  const [periodSnap, shiftSnap, marksSnap] = snaps;
  // A draft period is the admins' alone: to a member it does not exist yet.
  if (!periodSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (period.status === 'draft') return { ok: false, code: 'NOT_FOUND' };
  const now = scope.context.deps.now();
  if (stageAt(period.stages, now)?.method !== 'preferences') {
    return { ok: false, code: 'PERIOD_CLOSED' };
  }
  if (!shiftSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  writeMarks(transaction, scope, marksSnap, now);
  return { ok: true };
}

function writeMarks(transaction: Transaction, scope: Marking, snap: Snap, now: number): void {
  const marks = snap?.exists === true ? parsePreferences(snap.data()).byShift : {};
  const { shiftId, mark: value } = scope.input;
  const byShift = Object.fromEntries(Object.entries(marks).filter(([id]) => id !== shiftId));
  if (value !== 'can') byShift[shiftId] = value;
  const { orgId } = scope.context;
  transaction.set(scope.marksRef, { v: 1, orgId, byShift, updatedAt: new Date(now) });
}

type Snap = Snaps[number];

const preferenceInput = z.object({
  periodId: docId,
  shiftId: docId,
  mark: z.enum(PREFERENCE_MARKS),
});

/** One mark: who sets it, on which shift, and where the member's marks are kept. */
type Marking = {
  context: MemberContext;
  input: z.infer<typeof preferenceInput>;
  marksRef: DocumentReference;
};

export const savePreference = withMember('member', {
  input: preferenceInput,
  rateLimit: GENERAL_LIMIT,
  handler: (context, input): Promise<SavePreferenceAnswer> => {
    const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
    const shiftRef = periodRef.collection('shifts').doc(input.shiftId);
    const marksRef = periodRef.collection('preferences').doc(context.memberId);
    const scope = { context, input, marksRef };
    return recordedTransaction(context, [periodRef, shiftRef, marksRef], (transaction, snaps) =>
      mark(transaction, scope, snaps),
    );
  },
});
