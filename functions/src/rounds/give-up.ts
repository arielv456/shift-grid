// "give up the turn": the member whose turn runs ends it now. Unused picks carry over to
// their next turn, as after a timed-out turn. The turn's end is written in one transaction with the request
// record; the next turn starts after the commit, or at the dispatcher's next run if that fails.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import {
  isTurnRunning,
  parsePeriod,
  parseRoundState,
  turnMemberId,
  turnsStageAt,
  type Period,
  type RoundsStage,
  type RoundState,
} from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs, type Acting } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guarded, recordedTransaction, type Snaps } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { advanceAfter, roundRef, type TurnsTarget } from './turns.ts';

export type GiveUpAnswer = { ok: true } | Failure<'NOT_FOUND' | 'NOT_YOUR_TURN' | 'BUSY' | Refusal>;
type Reply = GiveUpAnswer;

const giveUpInput = z.object({ periodId: docId, stageId: docId });
type GiveUpInput = z.infer<typeof giveUpInput>;

/** A published period not yet over; its stored status may lag the clock, so the running stage decides. */
const LIVE_STATUSES = ['scheduled', 'active'];

/** One give-up; `target` is what to move on from once the turn's end has committed. */
type Scope = {
  context: MemberContext;
  input: GiveUpInput;
  periodRef: DocumentReference;
  turnRef: DocumentReference;
  target: TurnsTarget | null;
};

/** Ends the caller's running turn. */
function giveUp(transaction: Transaction, scope: Scope, snaps: Snaps): Reply {
  scope.target = null;
  const [periodSnap, turnSnap] = snaps;
  if (!periodSnap?.exists || !turnSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  const state = parseRoundState(turnSnap.data());
  const now = scope.context.deps.now();
  const stage = myTurnStage(scope, period, state, now);
  if (!stage) return { ok: false, code: 'NOT_YOUR_TURN' };
  transaction.update(scope.turnRef, { turnEndsAt: new Date(now) });
  auditGiveUp({ transaction, context: scope.context, now }, scope, stage, state);
  const { db } = scope.context.deps;
  scope.target = { db, org: scope.context.org, periodRef: scope.periodRef, period, stage };
  return { ok: true };
}

/** The named turns stage, when it runs now and the turn running in it is the caller's. */
function myTurnStage(
  scope: Scope,
  period: Period,
  state: RoundState,
  now: number,
): RoundsStage | null {
  const stage = turnsStageAt(period.stages, now);
  if (!LIVE_STATUSES.includes(period.status) || stage?.id !== scope.input.stageId) return null;
  const isMine = turnMemberId(state, stage.params) === scope.context.memberId;
  return isMine && isTurnRunning(state, now) ? stage : null;
}

function auditGiveUp(acting: Acting, scope: Scope, stage: RoundsStage, state: RoundState): void {
  auditAs(acting, {
    action: 'turn.giveUp',
    periodId: scope.periodRef.id,
    memberIds: [acting.context.memberId],
    params: { stageId: stage.id, round: state.round, picks: state.picksThisTurn },
  });
}

/** The give-up, then the next turn once it has committed. */
async function giveUpAndPass(scope: Scope): Promise<Reply> {
  const refs = [scope.periodRef, scope.turnRef];
  const answer = await recordedTransaction(scope.context, refs, (transaction, snaps) =>
    giveUp(transaction, scope, snaps),
  );
  const { target } = scope;
  if (target) await advanceAfter(target, scope.context.deps.now(), 'giveUpTurn: next turn failed');
  return answer;
}

export const giveUpTurn = withMember('member', {
  input: giveUpInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<GiveUpAnswer> => {
    const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
    const turnRef = roundRef(periodRef, input.stageId);
    const scope: Scope = { context, input, periodRef, turnRef, target: null };
    return guarded(context, () => giveUpAndPass(scope));
  },
});
