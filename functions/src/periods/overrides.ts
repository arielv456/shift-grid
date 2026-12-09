// One member's own limits for one period, set by an admin. Nothing given = the override is
// removed. The member's state and the period's derived fields follow.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import { parsePeriod, type Period } from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs, type Acting } from '../lib/acting.ts';
import {
  finish,
  withMember,
  type Answer,
  type Failure,
  type MemberContext,
} from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { refreshStates } from './assignments.ts';
import { docId } from './core.ts';
import { refreshDerived } from './violations.ts';

const limit = z.object({
  min: z.number().int().min(0).max(99).nullable(),
  max: z.number().int().min(0).max(99).nullable(),
});
const overrideInput = z.object({
  periodId: docId,
  memberId: docId,
  total: limit.nullable(),
  quotas: z.record(docId, limit),
  reason: z.string().trim().max(200).nullable(),
});
type OverrideInput = z.infer<typeof overrideInput>;
type Ref = DocumentReference;
type Code = 'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'UNKNOWN_ID';

export type SetOverrideAnswer = Answer<object, Code>;

export const setOverride = withMember('admin', {
  input: overrideInput,
  rateLimit: GENERAL_LIMIT,
  handler: setOverrideAs,
});

/** One override being set: by whom, at what instant, and where. */
type Overriding = {
  context: MemberContext;
  now: number;
  input: OverrideInput;
  periodRef: Ref;
  overrideRef: Ref;
};

async function setOverrideAs(
  context: MemberContext,
  input: OverrideInput,
): Promise<SetOverrideAnswer> {
  const { db } = context.deps;
  const overriding = overridingOf(context, input);
  const answer = await db.runTransaction((transaction) => setOverrideIn(transaction, overriding));
  if (!answer.ok) return answer;
  const { periodRef, now } = overriding;
  await refreshStates(db, periodRef, now, input.memberId);
  await refreshDerived(db, context.org, periodRef, now);
  return answer;
}

function overridingOf(context: MemberContext, input: OverrideInput): Overriding {
  const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const overrideRef = periodRef.collection('overrides').doc(input.memberId);
  return { context, now: context.deps.now(), input, periodRef, overrideRef };
}

async function setOverrideIn(
  transaction: Transaction,
  overriding: Overriding,
): Promise<SetOverrideAnswer> {
  const target = await readTarget(transaction, overriding);
  if (!target.ok) return target;
  const acting = { transaction, context: overriding.context, now: overriding.now };
  writeOverride(acting, overriding);
  auditOverride(acting, overriding, target.old);
  return finish(transaction, overriding.context, { ok: true });
}

type Snap = DocumentSnapshot | undefined;
type Target = { ok: true; old: Snap } | Failure<Code>;

async function readTarget(transaction: Transaction, overriding: Overriding): Promise<Target> {
  const { context, input, periodRef, overrideRef } = overriding;
  const memberRef = context.deps.db.doc(`orgs/${context.orgId}/members/${input.memberId}`);
  const [periodSnap, memberSnap, old] = await transaction.getAll(periodRef, memberRef, overrideRef);
  // Limits are for members of the org: not a join request, not someone who left.
  const isMember = periodSnap?.exists === true && memberSnap?.get('status') === 'active';
  if (!periodSnap || !isMember) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (period.status === 'archived') return { ok: false, code: 'PERIOD_ARCHIVED' };
  if (hasUnknownQuota(period, input)) return { ok: false, code: 'UNKNOWN_ID' };
  return { ok: true, old };
}

function hasUnknownQuota(period: Period, input: OverrideInput): boolean {
  const known = new Set(period.rules.quotas.map((quota) => quota.id));
  return Object.keys(input.quotas).some((id) => !known.has(id));
}

function writeOverride({ transaction, context, now }: Acting, { input, overrideRef }: Overriding) {
  const isEmpty = input.total === null && Object.keys(input.quotas).length === 0;
  if (isEmpty) {
    transaction.delete(overrideRef);
    return;
  }
  transaction.set(overrideRef, overrideDoc(context, input, now));
}

const overrideDoc = ({ orgId, caller }: MemberContext, input: OverrideInput, now: number) => ({
  v: 1,
  orgId,
  ...(input.total ? { total: input.total } : {}),
  ...(Object.keys(input.quotas).length > 0 ? { quotas: input.quotas } : {}),
  reason: input.reason,
  by: caller.uid,
  at: new Date(now),
});

function auditOverride(acting: Acting, { input, periodRef }: Overriding, old: Snap): void {
  auditAs(acting, {
    action: 'override.set',
    periodId: periodRef.id,
    memberIds: [input.memberId],
    before: limitValues(old?.get('total'), old?.get('quotas')),
    after: limitValues(input.total, input.quotas),
  });
}

/** The limits as plain values for the audit log: `total.min`, `quota.{id}.max` and so on. */
function limitValues(total: unknown, quotas: unknown): Record<string, number | null> {
  const flat: Record<string, number | null> = {};
  addLimit(flat, 'total', total);
  for (const [id, value] of Object.entries((quotas ?? {}) as Record<string, unknown>)) {
    addLimit(flat, `quota.${id}`, value);
  }
  return flat;
}

function addLimit(flat: Record<string, number | null>, key: string, value: unknown): void {
  const parsed = limit.safeParse(value);
  if (!parsed.success) return;
  flat[`${key}.min`] = parsed.data.min;
  flat[`${key}.max`] = parsed.data.max;
}
