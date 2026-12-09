// The draw at the start of a turns stage: the active members, a seed of 16 random bytes made here (never
// by a client), the order by lottery or rotation, and the first turn. The seed and the input are kept in the
// round state and the audit log, so anyone can repeat the shuffle. Safe to repeat: a stage is drawn once.
import { randomBytes } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import {
  drawInput,
  lotteryOrder,
  parseMember,
  parsePeriod,
  parseRoundState,
  rotationOrder,
} from '@shift-grid/rules';
import { addAudit } from '../lib/audit.ts';
import { SYSTEM } from '../periods/core.ts';
import {
  addTurnNotice,
  drawnState,
  firstTurn,
  roundRef,
  storedTurn,
  type Drawn,
  type TurnsTarget,
  type TurnUpdate,
} from './turns.ts';

const MAX_MEMBERS = 1000;

export const newSeed = (): string => randomBytes(16).toString('hex');

/** The active members, the draw's input; members with no login are in it and skipped later. */
async function activeMemberIds(target: TurnsTarget): Promise<string[]> {
  const snaps = await target.db
    .collection(`orgs/${target.org.orgId}/members`)
    .where('status', '==', 'active')
    .limit(MAX_MEMBERS)
    .get();
  return drawInput(
    snaps.docs.filter((doc) => parseMember(doc.data()).status === 'active').map((doc) => doc.id),
  );
}

/**
 * `rotation`: the order of the previous period's last drawn turns stage; none when it had no turns
 * stage or never drew one (then the draw is a lottery).
 */
async function previousOrder(target: TurnsTarget): Promise<string[] | null> {
  const { db, org, period } = target;
  if (period.prevPeriodId === null) return null;
  const previousRef = db.doc(`orgs/${org.orgId}/periods/${period.prevPeriodId}`);
  const snap = await previousRef.get();
  if (!snap.exists) return null;
  const turnStages = parsePeriod(snap.data())
    .stages.filter((stage) => stage.method === 'rounds' && stage.params.mode === 'turns')
    .sort((a, b) => b.startsAt - a.startsAt);
  for (const stage of turnStages) {
    const round = await roundRef(previousRef, stage.id).get();
    if (round.exists) return parseRoundState(round.data()).order;
  }
  return null;
}

/** Draws the stage's order and starts its first turn; false when it was drawn already. */
export async function startTurns(
  target: TurnsTarget,
  now: number,
  seed: string = newSeed(),
): Promise<boolean> {
  const { db, org, stage } = target;
  if ((await roundRef(target.periodRef, stage.id).get()).exists) return false;
  const input = await activeMemberIds(target);
  const order = await drawOrder(target, input, seed);
  const drawn = { orgId: org.orgId, stageId: stage.id, seed, inputMemberIds: input, order };
  const update = await firstTurn(target, drawnState(drawn), now);
  return db.runTransaction((transaction) =>
    commitDraw(transaction, target, { drawn, update, now }),
  );
}

/** The order by lottery, or by rotation from the previous period's. */
async function drawOrder(target: TurnsTarget, input: string[], seed: string): Promise<string[]> {
  return target.stage.params.order === 'rotation'
    ? rotationOrder(await previousOrder(target), input, seed)
    : lotteryOrder(input, seed);
}

/** A draw and its first turn, ready to be written. */
type Draw = { drawn: Drawn; update: TurnUpdate; now: number };

/** Writes the round state and the first turn's notice; false when another run drew first. */
async function commitDraw(
  transaction: Transaction,
  target: TurnsTarget,
  draw: Draw,
): Promise<boolean> {
  const ref = roundRef(target.periodRef, target.stage.id);
  if ((await transaction.get(ref)).exists) return false;
  transaction.create(ref, { ...drawnState(draw.drawn), ...storedTurn(draw.update) });
  addTurnNotice(transaction, target, draw.update, draw.now);
  auditDraw(transaction, target, draw);
  return true;
}

function auditDraw(transaction: Transaction, target: TurnsTarget, { drawn, now }: Draw): void {
  const { db, org, periodRef, stage } = target;
  const { seed, inputMemberIds, order } = drawn;
  addAudit(transaction, db, org.orgId, now, {
    action: 'round.draw',
    actorUid: SYSTEM,
    actorMemberId: null,
    periodId: periodRef.id,
    memberIds: [],
    params: { stageId: stage.id, method: stage.params.order, seed, inputMemberIds, order },
  });
}
