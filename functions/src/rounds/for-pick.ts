// What a pick does about turns outside its transaction: a turn that is over but not yet moved on is
// moved on before the pick is judged ("a pick … advances to the next turn", so the next member does not
// wait for the dispatcher), and a pick that ended its turn starts the next one after it commits.
import type { DocumentReference } from 'firebase-admin/firestore';
import {
  isFinished,
  isTurnRunning,
  parseRoundState,
  type Period,
  type RoundState,
  type RoundsStage,
} from '@shift-grid/rules';
import type { MemberContext } from '../lib/callable.ts';
import { advanceAfter, advanceTurn, roundRef, type TurnsTarget } from './turns.ts';

const targetOf = (
  context: MemberContext,
  periodRef: DocumentReference,
  period: Period,
  stage: RoundsStage,
): TurnsTarget => ({ db: context.deps.db, org: context.org, periodRef, period, stage });

async function readRound(
  periodRef: DocumentReference,
  stage: RoundsStage,
): Promise<RoundState | null> {
  const snap = await roundRef(periodRef, stage.id).get();
  return snap.exists ? parseRoundState(snap.data()) : null;
}

/** The round state for judging a pick, with an over turn moved on first; null outside a turns stage. */
export async function roundForPick(
  context: MemberContext,
  periodRef: DocumentReference,
  period: Period,
  stage: RoundsStage | null,
): Promise<RoundState | null> {
  if (stage === null) return null;
  const state = await readRound(periodRef, stage);
  const now = context.deps.now();
  if (state === null || isFinished(state, stage.params) || isTurnRunning(state, now)) return state;
  const moved = await advanceTurn(targetOf(context, periodRef, period, stage), now);
  return moved ? readRound(periodRef, stage) : state;
}

/** The pick ended the turn: the next one starts now; if that fails, the dispatcher starts it. */
export async function nextTurnAfterPick(
  context: MemberContext,
  periodRef: DocumentReference,
  period: Period,
  stage: RoundsStage,
): Promise<void> {
  const target = targetOf(context, periodRef, period, stage);
  await advanceAfter(target, context.deps.now(), 'next turn after a pick failed');
}
