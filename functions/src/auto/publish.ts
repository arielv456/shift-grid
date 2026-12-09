// Publishing an auto-assign draft. One transaction per member (`publishMember`), so a
// call that stops halfway resumes where it stopped, and nobody is assigned twice. Each member hears once
// and nobody hears while the period is still a draft: publishing the period tells them.
import type { Transaction } from 'firebase-admin/firestore';
import { parseDraft, parsePeriod } from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs } from '../lib/acting.ts';
import {
  earlierAnswer,
  withMember,
  type Answer,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { recordedTransaction, type Snaps } from '../lib/contention.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { allRequiredByPost } from '../periods/posts.ts';
import { refreshDerived } from '../periods/violations.ts';
import { publishMember, type Group, type Job } from './publish-member.ts';

export type PublishAutoDraftAnswer = Answer<
  { published: number; skipped: number },
  'NOT_FOUND' | 'PERIOD_CLOSED' | 'NOT_DRAFT' | Refusal
>;
type Reply = PublishAutoDraftAnswer;

/** Members published side by side; their transactions only meet on a shift with several places. */
const PARALLEL_MEMBERS = 8;

const publishInput = z.object({ periodId: docId, draftId: docId });

/** The draft's places by member, members sorted; members already published are left out. */
function byMember(assignments: { shiftId: string; memberId: string }[], done: string[]): Group[] {
  const groups = new Map<string, string[]>();
  for (const { shiftId, memberId } of assignments) {
    if (!done.includes(memberId)) groups.set(memberId, [...(groups.get(memberId) ?? []), shiftId]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The period, open, with its draft and what each post requires. */
async function loadJob(
  context: MemberContext,
  input: z.infer<typeof publishInput>,
): Promise<Job | Reply> {
  const orgRef = context.deps.db.doc(`orgs/${context.orgId}`);
  const periodRef = orgRef.collection('periods').doc(input.periodId);
  const periodSnap = await periodRef.get();
  if (!periodSnap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (period.status === 'closed' || period.status === 'archived') {
    return { ok: false, code: 'PERIOD_CLOSED' };
  }
  const draftRef = periodRef.collection('drafts').doc(input.draftId);
  return { context, period, periodRef, draftRef, required: await allRequiredByPost(orgRef) };
}

/** Marks the draft as publishing; an answer when it can't be published. */
async function startPublishing(job: Job): Promise<Reply | null> {
  return job.context.deps.db.runTransaction(async (transaction): Promise<Reply | null> => {
    const snap = await transaction.get(job.draftRef);
    if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
    const draft = parseDraft(snap.data());
    if (draft.status === 'discarded') return { ok: false, code: 'NOT_DRAFT' };
    if (draft.status === 'draft') transaction.update(job.draftRef, { status: 'publishing' });
    return null;
  });
}

/** Every member not yet published, a few at a time. */
async function publishAll(job: Job): Promise<void> {
  const draft = parseDraft((await job.draftRef.get()).data());
  const groups = byMember(draft.assignments, draft.publishedMemberIds);
  for (let start = 0; start < groups.length; start += PARALLEL_MEMBERS) {
    const batch = groups.slice(start, start + PARALLEL_MEMBERS);
    await Promise.all(batch.map((group) => publishMember(job, group)));
  }
}

function finishIn(transaction: Transaction, job: Job, [snap]: Snaps): Reply {
  if (!snap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const draft = parseDraft(snap.data());
  const published = draft.assignments.length - draft.skipped.length;
  const answer = { ok: true as const, published, skipped: draft.skipped.length };
  if (draft.status !== 'published') markPublished(transaction, job, answer);
  return answer;
}

function markPublished(transaction: Transaction, job: Job, counts: PublishCounts): void {
  const now = job.context.deps.now();
  transaction.update(job.draftRef, { status: 'published', publishedAt: new Date(now) });
  auditAs(
    { transaction, context: job.context, now },
    {
      action: 'draft.publish',
      periodId: job.periodRef.id,
      params: { draftId: job.draftRef.id, published: counts.published, skipped: counts.skipped },
    },
  );
}

type PublishCounts = { published: number; skipped: number };

export const publishAutoDraft = withMember('admin', {
  input: publishInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<PublishAutoDraftAnswer> => {
    const earlier = earlierAnswer<Reply>(await context.requestRef.get(), context.caller.uid);
    if (earlier) return earlier;
    const job = await loadJob(context, input);
    if ('ok' in job) return job;
    const refused = await startPublishing(job);
    if (refused) return refused;
    await publishAll(job);
    const answer = await recordedTransaction(context, [job.draftRef], (transaction, snaps) =>
      finishIn(transaction, job, snaps),
    );
    // Outside the transactions: safe to repeat, and only derived documents change.
    await refreshDerived(context.deps.db, context.org, job.periodRef, context.deps.now());
    return answer;
  },
});
