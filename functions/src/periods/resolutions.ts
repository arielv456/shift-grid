// Deciding about the assignments that stopped fitting: only what was found can be decided, and
// each decision is carried out — cancel it (the member is told, the place reopens) or keep it as a
// one-time exception, admins-only.
import type { DocumentReference } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  parsePeriod,
  parseShift,
  type OutboxTemplate,
  type Period,
  type ShiftDoc,
  type ViolationsResult,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, type Acting } from '../lib/acting.ts';
import type { MemberContext } from '../lib/callable.ts';
import { errorKind } from '../lib/error-kind.ts';
import { holdersOf, readStates, removeAssignments, type RawAssignment } from './assignments.ts';
import { shiftOverridesRef } from './findings.ts';

type Ref = DocumentReference;

const docId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const resolutionsInput = z
  .array(z.object({ shiftId: docId, assignmentId: docId, action: z.enum(['cancel', 'exception']) }))
  .max(500);
export type Resolution = z.infer<typeof resolutionsInput>[number];

/** What a change to a published period can answer besides a refusal. */
export type Outcome =
  | { status: 'saved' }
  | ({ status: 'needsDecision' } & ViolationsResult)
  | { status: 'partial'; failed: string[] };

/** The answer once the decisions were carried out: saved, or the shifts whose decisions failed. */
export const outcomeOf = (failed: string[]): Outcome =>
  failed.length > 0 ? { status: 'partial', failed } : { status: 'saved' };

/**
 * True when the admin's decisions do not yet cover everything that was found.
 * Pass the output of `decidable`, so the gate counts exactly what will be carried out.
 */
export function needsDecision(found: ViolationsResult, resolutions: Resolution[]): boolean {
  const decided = new Set(resolutions.map((item) => item.assignmentId));
  const cancelled = (shiftId: string): number =>
    resolutions.filter((item) => item.shiftId === shiftId && item.action === 'cancel').length;
  return (
    found.violations.some((violation) => !decided.has(violation.assignmentId)) ||
    found.overHeadcount.some((over) => over.assigned - cancelled(over.shiftId) > over.headcount)
  );
}

const keyOf = (shiftId: string, assignmentId: string): string => shiftId + '/' + assignmentId;

/** Whether a decision is about something found: a listed assignment, or a cancel on a crowded shift. */
function foundIn(found: ViolationsResult): (item: Resolution) => boolean {
  const listed = new Set(found.violations.map((item) => keyOf(item.shiftId, item.assignmentId)));
  const crowded = new Set(
    found.overHeadcount.flatMap((item) => item.assignmentIds.map((id) => keyOf(item.shiftId, id))),
  );
  return (item) => {
    const key = keyOf(item.shiftId, item.assignmentId);
    return listed.has(key) || (item.action === 'cancel' && crowded.has(key));
  };
}

/**
 * Only what was found can be decided. Anything else is ignored, so a stale or forged list never
 * cancels someone the change does not touch.
 */
function decidable(found: ViolationsResult, resolutions: Resolution[]): Resolution[] {
  const isFound = foundIn(found);
  // One decision per assignment: the first one sent counts, so a repeated cancel is not counted twice.
  const seen = new Set<string>();
  return resolutions.filter((item) => {
    if (seen.has(item.assignmentId) || !isFound(item)) return false;
    seen.add(item.assignmentId);
    return true;
  });
}

/** One batch of decisions: where, what was found, and the notice a cancelled member gets. */
export type Deciding = {
  context: MemberContext;
  periodRef: Ref;
  found: ViolationsResult;
  template: OutboxTemplate;
};
type ShiftDecision = Deciding & { shiftRef: Ref; wanted: Resolution[] };
type Live = { period: Period; shift: ShiftDoc; rawAssignments: RawAssignment[] };

/**
 * Carries out the decisions, one transaction per shift. Returns the shifts whose transaction
 * failed, so the caller can show a partial result.
 */
export async function applyResolutions(
  deciding: Deciding,
  resolutions: Resolution[],
): Promise<{ failed: string[] }> {
  const kept = decidable(deciding.found, resolutions);
  const failed: string[] = [];
  for (const shiftId of new Set(kept.map((item) => item.shiftId))) {
    const shiftRef = deciding.periodRef.collection('shifts').doc(shiftId);
    const wanted = kept.filter((item) => item.shiftId === shiftId);
    if (!(await tryShift({ ...deciding, shiftRef, wanted }))) failed.push(shiftId);
  }
  return { failed };
}

/** What stops a change from being saved yet, or null when nothing does. */
export type Undecided = ({ ok: true } & Exclude<Outcome, { status: 'saved' }>) | null;

/**
 * The gate before a change is saved: what the admin must still decide, the shifts whose decisions
 * failed, or null once every decision is carried out.
 */
export async function decideAll(deciding: Deciding, sent: Resolution[] = []): Promise<Undecided> {
  const resolutions = decidable(deciding.found, sent);
  if (needsDecision(deciding.found, resolutions)) {
    return { ok: true, status: 'needsDecision', ...deciding.found };
  }
  const { failed } = await applyResolutions(deciding, resolutions);
  return failed.length > 0 ? { ok: true, status: 'partial', failed } : null;
}

/** One shift failing does not undo the others; the admin sees which ones are left. */
async function tryShift(decision: ShiftDecision): Promise<boolean> {
  const { context, periodRef, shiftRef } = decision;
  try {
    await context.deps.db.runTransaction((transaction) =>
      decideShift(actingIn(transaction, context), decision),
    );
    return true;
  } catch (error) {
    const ids = { orgId: context.orgId, periodId: periodRef.id, shiftId: shiftRef.id };
    logger.warn('resolution failed', { ...ids, error: errorKind(error) });
    return false;
  }
}

async function decideShift(acting: Acting, decision: ShiftDecision): Promise<void> {
  const { periodRef, shiftRef } = decision;
  const [periodSnap, shiftSnap] = await acting.transaction.getAll(periodRef, shiftRef);
  if (!periodSnap?.exists || !shiftSnap?.exists) return;
  const live: Live = {
    period: parsePeriod(periodSnap.data()),
    shift: parseShift(shiftSnap.data()),
    rawAssignments: shiftSnap.get('assignments') as RawAssignment[],
  };
  await cancelIn(acting, decision, live);
  keepAsExceptions(acting, decision, live.shift);
}

/** The decided assignments still on the shift with the given action. */
function idsFor(wanted: Resolution[], shift: ShiftDoc, action: Resolution['action']): string[] {
  const present = new Set(shift.assignments.map((assignment) => assignment.id));
  return wanted
    .filter((item) => item.action === action && present.has(item.assignmentId))
    .map((item) => item.assignmentId);
}

async function cancelIn(acting: Acting, decision: ShiftDecision, live: Live): Promise<void> {
  const assignmentIds = idsFor(decision.wanted, live.shift, 'cancel');
  const memberIds = holdersOf(live.shift.assignments, assignmentIds);
  const states = await readStates(acting.transaction, decision.periodRef, memberIds);
  const reason = decision.template === 'shift.removedByAdmin' ? 'admin' : 'ruleChange';
  const removal = { ...decision, ...live, assignmentIds, states, reason };
  removeAssignments(acting.transaction, removal);
}

function keepAsExceptions(acting: Acting, decision: ShiftDecision, shift: ShiftDoc): void {
  const exceptions = idsFor(decision.wanted, shift, 'exception');
  if (exceptions.length === 0) return;
  writeExceptions(acting, decision, exceptions);
  auditAs(acting, {
    action: 'assignment.exception',
    periodId: decision.periodRef.id,
    shiftId: decision.shiftRef.id,
    memberIds: holdersOf(shift.assignments, exceptions),
    params: { assignmentIds: exceptions },
  });
}

function writeExceptions({ transaction, context }: Acting, decision: ShiftDecision, ids: string[]) {
  const byAssignment = Object.fromEntries(ids.map((id) => [id, exceptionOf(decision.found, id)]));
  const doc = { v: 1, orgId: context.orgId, byAssignment };
  transaction.set(shiftOverridesRef(decision.shiftRef), doc, { merge: true });
}

/** The rules a kept assignment bends, kept with it. */
const exceptionOf = (found: ViolationsResult, assignmentId: string) => ({
  overriddenRules: found.violations
    .filter((violation) => violation.assignmentId === assignmentId)
    .map(({ code, ruleId }) => ({ code, ...(ruleId ? { ruleId } : {}) })),
  reason: null,
  exception: true,
});
