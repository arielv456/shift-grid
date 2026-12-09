// The dispatcher, the part that moves periods along: status changes when a stage starts or
// ends and when a period is archived, the next period of a recurring one, and the holiday
// calendar kept filled. `now` is a parameter, so tests own the clock. Every step is safe to repeat.
import type { Firestore, QueryDocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { parseOrg, parsePeriod, wallClock, type PeriodStatus } from '@shift-grid/rules';
import { fillHolidays } from '../holidays/fill.ts';
import { addAudit } from '../lib/audit.ts';
import { readDispatcherState, recordStep } from '../lib/dispatcher-state.ts';
import { errorKind } from '../lib/error-kind.ts';
import { orgAt, orgRefOf } from '../lib/org-path.ts';
import { eachPage } from '../lib/paging.ts';
import type { NotifyDeps } from '../notify/deliver.ts';
import { runNotices } from '../notify/run-notices.ts';
import { RUN_BUDGET_MS, sendDue } from '../notify/send-due.ts';
import { runUsageStats } from '../orgs/usage.ts';
import { runTurns } from '../rounds/dispatch.ts';
import { settleLiveSwaps } from '../swaps/settle.ts';
import { recomputeCategories } from './calendar.ts';
import { isSuccessorDue, statusFields, SYSTEM } from './core.ts';
import { checkIntegrity } from './integrity.ts';
import type { PeriodRefAt } from './store.ts';
import { createSuccessor } from './successor.ts';
import { refreshDerived } from './violations.ts';

const DISPATCHED_STATUSES = ['scheduled', 'active', 'closed'];
const MAX_PER_RUN = 100;
const ORG_PAGE = 200;

/** Moves one published period to the status the clock gives it and sets when it is next due. */
function moveAlong(at: PeriodRefAt): Promise<boolean> {
  return at.db.runTransaction((transaction) => moveIn(transaction, at));
}

async function moveIn(transaction: Transaction, at: PeriodRefAt): Promise<boolean> {
  const snap = await transaction.get(at.periodRef);
  if (!snap.exists) return false;
  const period = parsePeriod(snap.data());
  if (!DISPATCHED_STATUSES.includes(period.status)) return false;
  const fields = statusFields(period, at.org.timezone, at.now);
  transaction.update(at.periodRef, fields);
  if (fields.status === period.status) return false;
  auditTransition(transaction, at, period.status, fields.status);
  return true;
}

function auditTransition(
  transaction: Transaction,
  { db, org, periodRef, now }: PeriodRefAt,
  before: PeriodStatus,
  after: PeriodStatus,
): void {
  addAudit(transaction, db, org.orgId, now, {
    action: 'period.transition',
    actorUid: SYSTEM,
    actorMemberId: null,
    periodId: periodRef.id,
    before: { status: before },
    after: { status: after },
  });
}

/** Once a month every active org gets the holidays it lacks for this year and the next. */
export async function fillCalendars(db: Firestore, now: number): Promise<void> {
  const month = wallClock(now, 'UTC').date.slice(0, 7);
  if ((await readDispatcherState(db)).holidaysMonth === month) return;
  const orgs = db.collection('orgs').where('status', '==', 'active').orderBy('__name__');
  await eachPage(orgs, ORG_PAGE, async (docs) => {
    for (const doc of docs) await fillOrgCalendar(db, doc, now);
  });
  await recordStep(db, { holidaysMonth: month, at: new Date(now) });
}

async function fillOrgCalendar(
  db: Firestore,
  doc: QueryDocumentSnapshot,
  now: number,
): Promise<void> {
  try {
    const org = parseOrg(doc.data());
    const year = Number(wallClock(now, org.timezone).date.slice(0, 4));
    const added = await fillHolidays(db, org.orgId, year);
    if (added > 0) await recomputeCategories(db, org, now);
  } catch (error) {
    // One org that can't be filled must not stop the others; it is tried again next month.
    logger.error('holiday fill failed', { orgId: doc.id, error: errorKind(error) });
  }
}

export type DispatchResult = { moved: number; created: number };
type Moving = { db: Firestore; now: number; result: DispatchResult };

/** "Period transitions": every published period whose next moment has come. */
export async function movePeriods(db: Firestore, now: number): Promise<DispatchResult> {
  const due = await db
    .collectionGroup('periods')
    .where('status', 'in', DISPATCHED_STATUSES)
    .where('nextTransitionAt', '<=', new Date(now))
    .orderBy('nextTransitionAt')
    .limit(MAX_PER_RUN)
    .get();
  const result: DispatchResult = { moved: 0, created: 0 };
  for (const doc of due.docs) await moveOne({ db, now, result }, doc);
  return result;
}

async function moveOne({ db, now, result }: Moving, doc: QueryDocumentSnapshot): Promise<void> {
  const orgRef = orgRefOf(doc.ref);
  if (!orgRef) return;
  try {
    const org = await orgAt(orgRef);
    if (org) await movePeriod({ db, org, periodRef: doc.ref, now }, doc, result);
  } catch (error) {
    // One period that fails must not hold back the others; it is due again at the next run.
    const ids = { orgId: orgRef.id, periodId: doc.id };
    logger.error('period transition failed', { ...ids, error: errorKind(error) });
  }
}

async function movePeriod(at: PeriodRefAt, doc: QueryDocumentSnapshot, result: DispatchResult) {
  const { db, org, periodRef, now } = at;
  // A disabled org keeps its periods' status correct but gets no new period and no notices.
  if (org.status === 'active' && isSuccessorDue(parsePeriod(doc.data()), org.timezone, now)) {
    if ((await createSuccessor(db, org, periodRef, now)) !== null) result.created += 1;
  }
  if (await moveAlong(at)) {
    result.moved += 1;
    // The derived numbers of the period are brought up to date at every change of status.
    await refreshDerived(db, org, periodRef, now);
  }
}

/** One step of the run: a failure is logged and the step is tried again next run. */
async function step<T>(failure: string, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    logger.error(failure, { error: errorKind(error) });
    return null;
  }
}

/** Each step runs even when another fails. */
export async function runDispatcher(
  db: Firestore,
  now: number,
  notify: NotifyDeps,
): Promise<DispatchResult> {
  const sendingDeadline = performance.now() + RUN_BUDGET_MS;
  const result = await step('period transitions failed', () => movePeriods(db, now));
  // Expired swaps and swaps whose shift or party changed; before sending, so their notices go out.
  await step('swap settling failed', () => settleLiveSwaps(db, now));
  // After the transitions (a stage may have just started): the draw, and turns that are over.
  // Before sending, so a turn's notice goes out in this run.
  await step('turns failed', () => runTurns(db, now));
  // After the transitions, which may open a stage; before sending, so the notices go out in this run.
  await step('notices failed', () => runNotices(db, now));
  // After the transitions and notices, so what they wrote to the outbox goes out in the same run.
  await step('outbox sending failed', () => sendDue(db, now, notify, sendingDeadline));
  await periodicSteps(db, now);
  return result ?? { moved: 0, created: 0 };
}

/** The monthly and nightly steps, after the rest: they add holidays or only read. */
async function periodicSteps(db: Firestore, now: number): Promise<void> {
  await step('holiday fill failed', () => fillCalendars(db, now));
  // Near the end: it only reads, and nothing else waits for it.
  const found = await step('integrity check failed', () => checkIntegrity(db, now));
  const mismatches = found?.reduce((sum, period) => sum + period.problems.length, 0) ?? null;
  // Last: the usage snapshot counts what the integrity check just found.
  await step('usage stats failed', () => runUsageStats(db, now, mismatches));
}
