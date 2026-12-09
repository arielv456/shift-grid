// "it's your turn" is queued for when the turn's clock starts running, which may be hours after
// the turn began. By then the member may have given the turn up or used it during the quiet hours, or the
// stage may have ended, so the sender asks this just before sending and drops a notice for a turn that is no
// longer theirs. The turn is told apart by its exact start, which the notice carries as `startedAt`:
// in a reversed order the same member may get the next turn at once, ending at the same minute.
import type { Firestore } from 'firebase-admin/firestore';
import {
  isTurnRunning,
  parsePeriod,
  parseRoundState,
  turnMemberId,
  turnsStageAt,
  type Org,
  type OutboxEntry,
  type Period,
  type RoundState,
} from '@shift-grid/rules';
import { roundRef } from './turns.ts';

/** False for a "your turn" notice whose turn is over or moved on; true for every other template. */
export async function isTurnNoticeCurrent(
  db: Firestore,
  org: Org,
  entry: OutboxEntry,
  now: number,
): Promise<boolean> {
  if (entry.template !== 'turn.yours') return true;
  const { periodId, stageId } = entry.params;
  if (typeof periodId !== 'string' || typeof stageId !== 'string') return false;
  const periodRef = db.doc(`orgs/${org.orgId}/periods/${periodId}`);
  const [periodSnap, roundSnap] = await db.getAll(periodRef, roundRef(periodRef, stageId));
  if (periodSnap?.exists !== true || roundSnap?.exists !== true) return false;
  const turn = { period: parsePeriod(periodSnap.data()), state: parseRoundState(roundSnap.data()) };
  return isStillTheirs(turn, entry, now);
}

/** The notice's turn still runs, in the stage it named, and is still the recipient's. */
function isStillTheirs(
  { period, state }: { period: Period; state: RoundState },
  entry: OutboxEntry,
  now: number,
): boolean {
  const stage = turnsStageAt(period.stages, now);
  if (stage === null || stage.id !== entry.params.stageId) return false;
  if (state.turnStartedAt !== entry.params.startedAt || !isTurnRunning(state, now)) return false;
  return turnMemberId(state, stage.params) === entry.recipients[0];
}
