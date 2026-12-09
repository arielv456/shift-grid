// The admin's edits to an auto-assign draft before publishing: take one place out, or throw the draft
// away. A draft assigns nobody, so neither tells a member anything; both are audited. Taking a place out
// recomputes the draft's report (empty places and their reasons, members still incomplete) against the period
// as it is now, inside the transaction that changes the draft, so two removals at once both count.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parseDraft, parsePeriod, summarizeDraft, type AutoInput } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import {
  earlierAnswer,
  withMember,
  type Failure,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { recordedTransaction, type Snaps } from '../lib/contention.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { loadAutoInput } from './input.ts';

export type RemoveDraftAssignmentAnswer =
  { ok: true } | Failure<'NOT_FOUND' | 'PERIOD_CLOSED' | 'NOT_DRAFT' | Refusal>;
type RemoveReply = RemoveDraftAssignmentAnswer;

export type DiscardDraftAnswer =
  { ok: true } | Failure<'NOT_FOUND' | 'NOT_DRAFT' | 'PUBLISHING' | Refusal>;
type DiscardReply = DiscardDraftAnswer;

const CLOSED_STATUSES = new Set(['closed', 'archived']);

const removeInput = z.object({ periodId: docId, draftId: docId, shiftId: docId, memberId: docId });
type RemoveInput = z.infer<typeof removeInput>;

type Draft = ReturnType<typeof parseDraft>;
type Kept = Draft['assignments'];

/** One removal: the draft and the period as read before its transaction. */
type Removal = {
  context: MemberContext;
  input: RemoveInput;
  draftRef: DocumentReference;
  autoInput: AutoInput;
};

/** The draft's period and what auto-assign reads, or why there is nothing to remove from. */
async function loadRemoval(
  context: MemberContext,
  input: RemoveInput,
): Promise<Removal | RemoveReply> {
  const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const draftRef = periodRef.collection('drafts').doc(input.draftId);
  const [periodSnap, draftSnap] = await Promise.all([periodRef.get(), draftRef.get()]);
  if (!periodSnap.exists || !draftSnap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (CLOSED_STATUSES.has(period.status)) return { ok: false, code: 'PERIOD_CLOSED' };
  // Read outside the transaction like a run (no long reads inside one); the draft itself is read again.
  const options = { scope: parseDraft(draftSnap.data()).scope, now: context.deps.now() };
  const source = { db: context.deps.db, orgId: context.orgId, periodRef, period };
  const autoInput = await loadAutoInput(source, options);
  return { context, input, draftRef, autoInput };
}

function removePlace(transaction: Transaction, removal: Removal, snaps: Snaps): RemoveReply {
  const [snap] = snaps;
  if (!snap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const draft = parseDraft(snap.data());
  if (draft.status !== 'draft') return { ok: false, code: 'NOT_DRAFT' };
  const { shiftId, memberId } = removal.input;
  const isTarget = (item: { shiftId: string; memberId: string }): boolean =>
    item.shiftId === shiftId && item.memberId === memberId;
  if (!draft.assignments.some(isTarget)) return { ok: false, code: 'NOT_FOUND' };
  const kept = draft.assignments.filter((item) => !isTarget(item));
  writeRemoval(transaction, removal, draft, kept);
  return { ok: true };
}

function writeRemoval(transaction: Transaction, removal: Removal, draft: Draft, kept: Kept): void {
  const { input } = removal;
  const removed = [...draft.removed, { shiftId: input.shiftId, memberId: input.memberId }];
  const report = summarizeDraft(removal.autoInput, kept, { isOptimal: draft.optimal, removed });
  transaction.update(removal.draftRef, {
    // Not the report's list: a place whose shift or member is gone stays, and publishing says why.
    assignments: kept,
    unassigned: report.unassigned,
    incomplete: report.incomplete,
    removed,
  });
  auditRemoval(transaction, removal);
}

function auditRemoval(transaction: Transaction, { context, input }: Removal): void {
  auditAs(actingIn(transaction, context), {
    action: 'draft.edit',
    periodId: input.periodId,
    shiftId: input.shiftId,
    // Not in `memberIds`: a draft is the admins' alone, so it stays out of the member's history.
    params: { draftId: input.draftId, removedMemberId: input.memberId },
  });
}

export const removeAutoDraftAssignment = withMember('admin', {
  input: removeInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<RemoveDraftAssignmentAnswer> => {
    const earlier = earlierAnswer<RemoveReply>(await context.requestRef.get(), context.caller.uid);
    if (earlier) return earlier;
    const removal = await loadRemoval(context, input);
    if ('ok' in removal) return removal;
    return recordedTransaction(context, [removal.draftRef], (transaction, snaps) =>
      removePlace(transaction, removal, snaps),
    );
  },
});

/** One discard: who asks, and which draft. */
type Discarding = { context: MemberContext; input: { periodId: string; draftId: string } };

function discard(transaction: Transaction, discarding: Discarding, [snap]: Snaps): DiscardReply {
  if (!snap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const { status } = parseDraft(snap.data());
  // Half-published is finished first: its members already hold their places.
  if (status === 'publishing') return { ok: false, code: 'PUBLISHING' };
  if (status === 'published') return { ok: false, code: 'NOT_DRAFT' };
  if (status !== 'draft') return { ok: true };
  transaction.update(snap.ref, { status: 'discarded' });
  auditDiscard(transaction, discarding);
  return { ok: true };
}

function auditDiscard(transaction: Transaction, { context, input }: Discarding): void {
  auditAs(actingIn(transaction, context), {
    action: 'draft.discard',
    periodId: input.periodId,
    params: { draftId: input.draftId },
  });
}

export const discardAutoDraft = withMember('admin', {
  input: z.object({ periodId: docId, draftId: docId }),
  rateLimit: GENERAL_LIMIT,
  handler: (context, input): Promise<DiscardDraftAnswer> => {
    const path = `orgs/${context.orgId}/periods/${input.periodId}/drafts/${input.draftId}`;
    return recordedTransaction(context, [context.deps.db.doc(path)], (transaction, snaps) =>
      discard(transaction, { context, input }, snaps),
    );
  },
});
