// An admin assigns a member to a shift. The same check as a pick with `actor: admin`: a full
// shift or a member already on it blocks; every other rule the assignment bends comes back as a warning the
// admin must have seen. The warnings are worked out again inside the transaction, so one that appeared
// after the sheet was drawn (a pick by the same member meanwhile) is shown before anything is written.
// The transaction locks what a pick locks — the shift, the member's state and override, their states in the
// neighbouring periods — plus the member document, so a member removed meanwhile is not assigned.
// The member is told, except in a draft: publishing tells them. The reason stays in the
// admins-only overrides document; the audit entry holds the rule codes only.
import type { DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  checkAssignment,
  failureOf,
  parseAccess,
  parseMember,
  type CheckResult,
  type Failure as CheckFailure,
  type Picking,
} from '@shift-grid/rules';
import { z } from 'zod';
import { addAudit, type AuditInput } from '../lib/audit.ts';
import {
  earlierAnswer,
  finish,
  withMember,
  type Failure,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { guarded } from '../lib/contention.ts';
import { addOutbox, shiftParams } from '../lib/outbox.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { readStates, type StateEntry } from '../periods/assignments.ts';
import { docId } from '../periods/core.ts';
import { adjacentRefs } from './member-shifts.ts';
import {
  addAssignment,
  addStateItem,
  liveOf,
  placementInput,
  readSetup,
  type Live,
  type NewAssignment,
  type Placing,
  type Setup,
} from './placement.ts';

/** The reason an admin may give is capped like the stored field. */
const REASON_MAX = 200;

/** Checks 1, 2 and 7 don't apply to an admin. */
const CLOSED: Picking = { open: false, reason: 'closed', at: null };

type Warning = Pick<CheckFailure, 'code' | 'ruleId' | 'params'>;

export type AssignAnswer =
  | { ok: true; assignmentId: string }
  | { ok: false; code: 'NEEDS_CONFIRM'; warnings: Warning[] }
  | ({ ok: false } & Warning)
  | Failure<'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'NOT_ACTIVE_MEMBER' | 'BUSY' | Refusal>;

const ruleRef = z.object({ code: z.string().min(1).max(40), ruleId: docId.optional() });
type RuleRef = z.infer<typeof ruleRef>;

const assignInput = z.object({
  periodId: docId,
  shiftId: docId,
  memberId: docId,
  /** The rules the admin saw and confirmed in the sheet. */
  acceptedWarnings: z.array(ruleRef).max(20),
  reason: z
    .string()
    .trim()
    .max(REASON_MAX)
    .nullable()
    .transform((value) => (value === '' ? null : value)),
});
type AssignInput = z.infer<typeof assignInput>;

type Scope = { context: MemberContext; input: AssignInput; prepared: Setup };

/** The rules the assignment bends, and the admin's reason for bending them. */
type Bent = { warnings: Warning[]; reason: string | null };

const sameRule = (a: RuleRef, b: RuleRef): boolean => a.code === b.code && a.ruleId === b.ruleId;

const allConfirmed = (warnings: Warning[], accepted: RuleRef[]): boolean =>
  warnings.every((warning) => accepted.some((rule) => sameRule(rule, warning)));

type Read = {
  requestSnap: DocumentSnapshot | undefined;
  shiftSnap: DocumentSnapshot | undefined;
  memberSnap: DocumentSnapshot | undefined;
  accessSnap: DocumentSnapshot | undefined;
  adjacentSnaps: (DocumentSnapshot | undefined)[];
  entry: StateEntry | undefined;
};

/** Every read of the transaction, before any write. */
async function readAssign(transaction: Transaction, scope: Scope): Promise<Read> {
  const { context, input, prepared } = scope;
  const { db } = context.deps;
  const [requestSnap, shiftSnap, memberSnap, accessSnap, ...adjacentSnaps] =
    await transaction.getAll(
      context.requestRef,
      prepared.periodRef.collection('shifts').doc(input.shiftId),
      db.doc(`orgs/${context.orgId}/members/${input.memberId}`),
      db.doc(`orgs/${context.orgId}/access/${context.caller.uid}`),
      ...adjacentRefs(db, context.orgId, prepared.period, input.memberId),
    );
  const states = await readStates(transaction, prepared.periodRef, [input.memberId]);
  const entry = states.get(input.memberId);
  return { requestSnap, shiftSnap, memberSnap, accessSnap, adjacentSnaps, entry };
}

function isActiveAdmin(accessSnap: DocumentSnapshot | undefined): boolean {
  const caller = accessSnap?.exists === true ? parseAccess(accessSnap.data()) : null;
  return caller?.status === 'active' && caller.role === 'admin';
}

/** The member's display name, or null when they are not an active member. */
function activeName(memberSnap: DocumentSnapshot | undefined): string | null {
  const target = memberSnap?.exists === true ? parseMember(memberSnap.data()) : null;
  return target?.status === 'active' && !target.archived ? target.displayName : null;
}

async function assignInTransaction(scope: Scope): Promise<AssignAnswer> {
  return scope.context.deps.db.runTransaction((transaction) =>
    assignTransaction(transaction, scope),
  );
}

async function assignTransaction(transaction: Transaction, scope: Scope): Promise<AssignAnswer> {
  const { context } = scope;
  const read = await readAssign(transaction, scope);
  const earlier = earlierAnswer<AssignAnswer>(read.requestSnap, context.caller.uid);
  if (earlier) return earlier;
  const done = (answer: AssignAnswer): AssignAnswer => finish(transaction, context, answer);
  if (!isActiveAdmin(read.accessSnap)) return done({ ok: false, code: 'NOT_ALLOWED' });
  const displayName = activeName(read.memberSnap);
  if (displayName === null) return done({ ok: false, code: 'NOT_ACTIVE_MEMBER' });
  const { shiftSnap, entry } = read;
  if (!shiftSnap?.exists || !entry) return done({ ok: false, code: 'NOT_FOUND' });
  const live = liveOf(shiftSnap, entry, read.adjacentSnaps);
  return judgeAndWrite(transaction, scope, { live, displayName });
}

/** What the transaction found: the live shift and member, and the member's name for the assignment. */
type Found = { live: Live; displayName: string };

function judgeAndWrite(transaction: Transaction, scope: Scope, found: Found): AssignAnswer {
  const { context, input, prepared } = scope;
  const now = context.deps.now();
  const result = adminCheck(prepared, found.live, now);
  const done = (answer: AssignAnswer): AssignAnswer => finish(transaction, context, answer);
  if (!result.ok) return done({ ok: false, ...failureOf(result) });
  const warnings = result.warnings.map((warning) => failureOf(warning));
  if (!allConfirmed(warnings, input.acceptedWarnings)) {
    return done({ ok: false, code: 'NEEDS_CONFIRM', warnings });
  }
  const assignment = newAssignment(scope, found, now);
  const placing = { context, setup: prepared, live: found.live, assignment };
  writeAssignment(transaction, placing, { warnings, reason: input.reason });
  return done({ ok: true, assignmentId: assignment.id });
}

const adminCheck = (prepared: Setup, live: Live, now: number): CheckResult =>
  checkAssignment({ ...placementInput(prepared, live), actor: 'admin', now, picking: CLOSED });

const newAssignment = (scope: Scope, found: Found, now: number): NewAssignment => ({
  id: found.live.shiftSnap.ref.collection('assignments').doc().id,
  memberId: scope.input.memberId,
  displayName: found.displayName,
  source: 'admin',
  stageId: null,
  round: null,
  at: now,
  by: scope.context.caller.uid,
});

/** Writes the assignment, the member's state, the bent rules, the notice and the audit entry. */
function writeAssignment(transaction: Transaction, placing: Placing, bent: Bent): void {
  addAssignment(transaction, placing);
  addStateItem(transaction, placing);
  recordOverride(transaction, placing, bent);
  if (placing.setup.period.status !== 'draft') noticeAssigned(transaction, placing);
  auditAssign(transaction, placing, bent);
}

const ruleOf = ({ code, ruleId }: Warning): RuleRef =>
  ruleId === undefined ? { code } : { code, ruleId };

/** Writes the overrides entry when the admin bent a rule; a later decision may add to the same doc. */
function recordOverride(transaction: Transaction, placing: Placing, bent: Bent): void {
  if (bent.warnings.length === 0) return;
  const { context, live, assignment } = placing;
  const overriddenRules = bent.warnings.map(ruleOf);
  transaction.set(
    live.shiftSnap.ref.collection('admin').doc('overrides'),
    {
      v: 1,
      orgId: context.orgId,
      byAssignment: { [assignment.id]: { overriddenRules, reason: bent.reason, exception: false } },
    },
    { merge: true },
  );
}

function noticeAssigned(transaction: Transaction, placing: Placing): void {
  const { context, assignment } = placing;
  addOutbox(transaction, context.deps.db, context.orgId, assignment.at, {
    template: 'shift.assignedByAdmin',
    params: shiftParams(placing.setup.periodRef.id, placing.live.shiftSnap.id, placing.live.shift),
    recipients: [assignment.memberId],
  });
}

function auditAssign(transaction: Transaction, placing: Placing, bent: Bent): void {
  const { context, setup, live, assignment } = placing;
  addAudit(transaction, context.deps.db, context.orgId, assignment.at, {
    action: 'assignment.admin',
    actorUid: context.caller.uid,
    actorMemberId: context.memberId,
    periodId: setup.periodRef.id,
    shiftId: live.shiftSnap.id,
    memberIds: [assignment.memberId],
    params: auditParams(assignment.id, bent),
  });
}

const auditParams = (assignmentId: string, { warnings, reason }: Bent): AuditParams => ({
  assignmentId,
  overriddenRules: warnings.map(({ code, ruleId }) =>
    ruleId === undefined ? code : `${code}:${ruleId}`,
  ),
  // The reason is kept only with a bent rule (recordOverride), so only then is there one.
  hasReason: warnings.length > 0 && reason !== null,
});
type AuditParams = NonNullable<AuditInput['params']>;

/** The answer when the period or the shift is unknown, or the period is archived. */
async function unchangeable(context: MemberContext, setup: Setup | null): Promise<AssignAnswer> {
  const earlier = earlierAnswer<AssignAnswer>(await context.requestRef.get(), context.caller.uid);
  // An archived period is history: it is read, never changed.
  return earlier ?? { ok: false, code: setup ? 'PERIOD_ARCHIVED' : 'NOT_FOUND' };
}

export const assignShift = withMember('admin', {
  input: assignInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<AssignAnswer> => {
    const prepared = await readSetup(context, input);
    if (!prepared || prepared.period.status === 'archived') return unchangeable(context, prepared);
    // The same answer as a pick when Firestore gives up under contention.
    return guarded(context, () => assignInTransaction({ context, input, prepared }));
  },
});
