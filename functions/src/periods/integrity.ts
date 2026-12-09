// The nightly integrity check: every scheduled or active period's member states are rebuilt from its
// shifts and every difference is reported. It only reads; a repair is a human decision.
import type { DocumentReference, Firestore, QuerySnapshot } from 'firebase-admin/firestore';
import {
  integrityProblems,
  overrideOf,
  parseMemberState,
  parseOverride,
  parsePeriod,
  parseShift,
  wallClock,
  type IntegrityProblem,
} from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { isNightlyDue, recordStep } from '../lib/dispatcher-state.ts';
import { errorKind } from '../lib/error-kind.ts';
import { orgAt, orgRefOf } from '../lib/org-path.ts';

/** Periods whose states still change: closed and archived ones are history. */
const CHECKED_STATUSES = ['scheduled', 'active'];
/** Read budget: at most this many periods a night, like the turns query. */
const MAX_PERIODS = 200;

type Ref = DocumentReference;
export type PeriodProblems = { orgId: string; periodId: string; problems: IntegrityProblem[] };

const byId = <T>(snap: QuerySnapshot, parse: (data: unknown) => T): Map<string, T> =>
  new Map(snap.docs.map((doc) => [doc.id, parse(doc.data())]));

/** One period: its shifts, member states and overrides, read without a transaction (nothing is written). */
export async function checkPeriodIntegrity(periodRef: Ref): Promise<IntegrityProblem[]> {
  const [periodSnap, shifts, states, overrides] = await Promise.all([
    periodRef.get(),
    periodRef.collection('shifts').get(),
    periodRef.collection('memberStates').get(),
    periodRef.collection('overrides').get(),
  ]);
  if (!periodSnap.exists) return [];
  return integrityProblems({
    rules: parsePeriod(periodSnap.data()).rules,
    shifts: shifts.docs.map((doc) => ({ id: doc.id, ...parseShift(doc.data()) })),
    states: byId(states, parseMemberState),
    overrides: byId(overrides, (data) => overrideOf(parseOverride(data))),
  });
}

/**
 * Once a night (the UTC date, stored in `platform/dispatcher`): checks every scheduled or active period
 * and logs each difference as an error with IDs only, which a log-based alert reaches.
 */
export async function checkIntegrity(db: Firestore, now: number): Promise<PeriodProblems[] | null> {
  const clock = wallClock(now, 'UTC');
  if (!(await isNightlyDue(db, clock, 'integrityDate'))) return null;
  const periods = await db
    .collectionGroup('periods')
    .where('status', 'in', CHECKED_STATUSES)
    .limit(MAX_PERIODS)
    .get();
  const found = await checkEach(periods.docs.map((doc) => doc.ref));
  await recordStep(db, { integrityDate: clock.date, at: new Date(now) });
  return found;
}

/** The periods one at a time, keeping those with problems. */
async function checkEach(periodRefs: Ref[]): Promise<PeriodProblems[]> {
  const found: PeriodProblems[] = [];
  for (const periodRef of periodRefs) {
    const problems = await checkOne(periodRef);
    if (problems) found.push(problems);
  }
  return found;
}

/** One period of the sweep: its problems, or null when it has none or is not in a live org. */
async function checkOne(periodRef: Ref): Promise<PeriodProblems | null> {
  const orgRef = orgRefOf(periodRef);
  if (!orgRef) return null;
  const ids = { orgId: orgRef.id, periodId: periodRef.id };
  try {
    if ((await orgAt(orgRef)) === null) return null;
    const problems = await checkPeriodIntegrity(periodRef);
    for (const problem of problems) logger.error('integrity mismatch', { ...ids, ...problem });
    return problems.length === 0 ? null : { ...ids, problems };
  } catch (error) {
    // One period that can't be read must not hide the others; it is checked again tomorrow.
    logger.error('integrity check failed', { ...ids, error: errorKind(error) });
    return null;
  }
}
