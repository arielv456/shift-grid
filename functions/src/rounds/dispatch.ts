// The dispatcher's turns step ("Active turns"): every live period whose running stage is a
// turns stage gets its order drawn if it has none, and its turn moved on if the turn is over. A pick and a
// give-up move turns on themselves; this step matters when nobody acts, or when the draw is due.
import type { DocumentReference, Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { parsePeriod, turnsStageAt } from '@shift-grid/rules';
import { errorKind } from '../lib/error-kind.ts';
import { orgAt, orgRefOf } from '../lib/org-path.ts';
import { startTurns } from './draw.ts';
import { advanceTurn, roundRef, type TurnsTarget } from './turns.ts';

/** Periods read per page; every page is read, so no live period is ever left out of the turns step. */
const PERIOD_PAGE = 200;
const LIVE_STATUSES = ['scheduled', 'active'];

export type TurnsResult = { drawn: number; moved: number };

/** Draws or moves on the turns of one live period, if its running stage is a turns stage. */
async function runPeriod(sweep: Sweep, doc: QueryDocumentSnapshot): Promise<void> {
  const orgRef = orgRefOf(doc.ref);
  if (orgRef === null) return;
  try {
    const target = await turnsTarget(sweep, doc, orgRef);
    if (target) await stepTurns(target, sweep.now, sweep.result);
  } catch (error) {
    // One period that fails must not hold back the others; it is looked at again on the next run.
    logger.error('turns step failed', {
      orgId: orgRef.id,
      periodId: doc.id,
      error: errorKind(error),
    });
  }
}

/** One run of the turns step. */
type Sweep = { db: Firestore; now: number; result: TurnsResult };

/** The period's running turns stage, if it has one and its org is active. */
async function turnsTarget(
  { db, now }: Sweep,
  doc: QueryDocumentSnapshot,
  orgRef: DocumentReference,
): Promise<TurnsTarget | null> {
  const period = parsePeriod(doc.data());
  const stage = turnsStageAt(period.stages, now);
  if (stage === null) return null;
  const org = await orgAt(orgRef);
  // The period must be the org's too; a disabled org's turns stand still.
  if (org?.orgId !== period.orgId || org.status !== 'active') return null;
  return { db, org, periodRef: doc.ref, period, stage };
}

/** Draws the order when there is none, or moves an over turn on. */
async function stepTurns(target: TurnsTarget, now: number, result: TurnsResult): Promise<void> {
  if (!(await roundRef(target.periodRef, target.stage.id).get()).exists) {
    if (await startTurns(target, now)) result.drawn += 1;
  } else if (await advanceTurn(target, now)) {
    result.moved += 1;
  }
}

export async function runTurns(db: Firestore, now: number): Promise<TurnsResult> {
  const result: TurnsResult = { drawn: 0, moved: 0 };
  // The stored status may lag the clock by a run (a stage that just started); the running stage decides.
  const query = db.collectionGroup('periods').where('status', 'in', LIVE_STATUSES);
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await (last ? query.startAfter(last) : query).limit(PERIOD_PAGE).get();
    for (const doc of page.docs) await runPeriod({ db, now, result }, doc);
    last = page.docs.at(-1);
    if (page.size < PERIOD_PAGE) break;
  }
  return result;
}
