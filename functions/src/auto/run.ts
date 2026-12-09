// An admin runs auto-assign: read the period, solve, and keep the result as the period's one
// draft. The solve runs before the transaction (no network calls inside one); the transaction discards the
// previous draft and writes the new one together, so two runs at once still leave one draft. Nothing is
// assigned here: publishing checks every place again (publish.ts).
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parsePeriod, type Draft } from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { auditAs } from '../lib/acting.ts';
import {
  earlierAnswer,
  withMember,
  type Answer,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { recordedTransaction } from '../lib/contention.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { loadAutoInput, type AutoSource } from './input.ts';
import { solveDraft } from './solve.ts';

export type RunAutoAssignAnswer = Answer<
  { draftId: string },
  'NOT_FOUND' | 'PERIOD_CLOSED' | 'PUBLISHING' | Refusal
>;
type Reply = RunAutoAssignAnswer;

/** A period that ended, or is history, gets no new assignments from a draft. */
const CLOSED_STATUSES = new Set(['closed', 'archived']);

const runInput = z.object({ periodId: docId, scope: z.enum(['all', 'empty']) });
type RunInput = z.infer<typeof runInput>;

/** A new draft has published nobody and lost no place yet. */
const UNPUBLISHED = { removed: [], publishedMemberIds: [], skipped: [], publishedAt: null };

/** One run: the solved draft and where it is kept. */
type Saving = {
  context: MemberContext;
  input: RunInput;
  draftRef: DocumentReference;
  draft: Draft;
};

/** The period, still open; an answer when there is nothing to run on. */
async function loadSource(context: MemberContext, input: RunInput): Promise<AutoSource | Reply> {
  const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const periodSnap = await periodRef.get();
  if (!periodSnap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (CLOSED_STATUSES.has(period.status)) return { ok: false, code: 'PERIOD_CLOSED' };
  return { db: context.deps.db, orgId: context.orgId, periodRef, period };
}

async function solve(context: MemberContext, source: AutoSource, input: RunInput): Promise<Draft> {
  const autoInput = await loadAutoInput(source, { scope: input.scope, now: context.deps.now() });
  const { draft, stats } = await solveDraft(autoInput);
  // Sizes and times only: no names, no member IDs.
  logger.info('auto-assign solved', {
    orgId: context.orgId,
    periodId: input.periodId,
    ...stats,
    isOptimal: draft.isOptimal,
    assigned: draft.assignments.length,
  });
  return draft;
}

/** Discards the open draft and keeps the new one. */
async function saveDraft(transaction: Transaction, saving: Saving): Promise<Reply> {
  const drafts = saving.draftRef.parent;
  const open = await transaction.get(
    drafts.where('status', 'in', ['draft', 'publishing']).limit(10),
  );
  // A draft being published is finished first; running again would discard it halfway.
  if (open.docs.some((doc) => doc.get('status') === 'publishing')) {
    return { ok: false, code: 'PUBLISHING' };
  }
  const now = saving.context.deps.now();
  for (const doc of open.docs) transaction.update(doc.ref, { status: 'discarded' });
  transaction.create(saving.draftRef, draftDoc(saving, now));
  auditRun(transaction, saving, now, open.size);
  return { ok: true, draftId: saving.draftRef.id };
}

const draftDoc = ({ context, input, draft }: Saving, now: number): Record<string, unknown> => ({
  v: 1,
  orgId: context.orgId,
  createdBy: context.memberId,
  createdAt: new Date(now),
  scope: input.scope,
  status: 'draft',
  optimal: draft.isOptimal,
  assignments: draft.assignments,
  unassigned: draft.unassigned,
  incomplete: draft.incomplete,
  ...UNPUBLISHED,
});

function auditRun(transaction: Transaction, saving: Saving, now: number, discarded: number): void {
  const { context, input, draft, draftRef } = saving;
  const acting = { transaction, context, now };
  auditAs(acting, {
    action: 'draft.run',
    periodId: input.periodId,
    params: {
      draftId: draftRef.id,
      scope: input.scope,
      isOptimal: draft.isOptimal,
      assigned: draft.assignments.length,
      discarded,
    },
  });
}

export const runAutoAssign = withMember('admin', {
  input: runInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<RunAutoAssignAnswer> => {
    const earlier = earlierAnswer<Reply>(await context.requestRef.get(), context.caller.uid);
    if (earlier) return earlier;
    const source = await loadSource(context, input);
    if ('ok' in source) return source;
    const draft = await solve(context, source, input);
    const saving = { context, input, draftRef: source.periodRef.collection('drafts').doc(), draft };
    return recordedTransaction(context, [], (transaction) => saveDraft(transaction, saving));
  },
});
