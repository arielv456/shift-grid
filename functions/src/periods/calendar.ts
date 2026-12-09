// A shift's categories are derived from its hours, the holiday calendar and the Shabbat/holiday
// window. When the calendar or a window changes, they are recomputed here for every period that is not
// archived, together with the member states that copy them. Assignments that stop fitting then show up in
// the period's list of violations.
import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import {
  parsePeriod,
  parseShift,
  shiftCategoryIds,
  type HolyWindow,
  type Org,
  type ShiftDoc,
} from '@shift-grid/rules';
import { readStates, writeStatesMoved } from './assignments.ts';
import { loadSetup, MAX_SHIFTS, windowsFor, type PeriodAt, type Setup } from './store.ts';
import { refreshDerived } from './violations.ts';

const LIVE_STATUSES = ['draft', 'scheduled', 'active', 'closed'];
const MAX_LIVE_PERIODS = 60;

/** One org's recompute, with its setup read once. */
type Recategorizing = { db: Firestore; org: Org; now: number; setup: Setup };
/** One period of it, with the holy windows around its dates. */
type PeriodRecategorizing = Recategorizing & PeriodAt & { windows: HolyWindow[] };

const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/** Returns how many shifts changed. Safe to repeat. */
export async function recomputeCategories(db: Firestore, org: Org, now: number): Promise<number> {
  const setup = await loadSetup(db, org.orgId);
  const periods = await db
    .collection(`orgs/${org.orgId}/periods`)
    .where('status', 'in', LIVE_STATUSES)
    .limit(MAX_LIVE_PERIODS)
    .get();
  let changed = 0;
  for (const periodDoc of periods.docs) {
    changed += await recomputePeriod({ db, org, now, setup }, periodDoc);
  }
  return changed;
}

async function recomputePeriod(
  base: Recategorizing,
  periodDoc: QueryDocumentSnapshot,
): Promise<number> {
  const period = parsePeriod(periodDoc.data());
  const windows = windowsFor(base.org, base.setup, period);
  const at: PeriodRecategorizing = { ...base, periodRef: periodDoc.ref, period, windows };
  const shifts = await periodDoc.ref.collection('shifts').limit(MAX_SHIFTS).get();
  const stale = shifts.docs.filter((doc) => isStale(at, parseShift(doc.data())));
  for (const shiftDoc of stale) {
    await base.db.runTransaction((transaction) => recategorize(transaction, at, shiftDoc.ref));
  }
  if (stale.length > 0) await refreshDerived(base.db, base.org, periodDoc.ref, base.now);
  return stale.length;
}

const categoriesFor = (at: PeriodRecategorizing, shift: ShiftDoc): string[] =>
  shiftCategoryIds(shift, at.windows, at.setup.calendarCategoryId);

const isStale = (at: PeriodRecategorizing, shift: ShiftDoc): boolean =>
  !sameIds(shift.categoryIds, categoriesFor(at, shift));

async function recategorize(
  transaction: Transaction,
  at: PeriodRecategorizing,
  shiftRef: DocumentReference,
): Promise<void> {
  const snap = await transaction.get(shiftRef);
  if (!snap.exists) return;
  const shift = parseShift(snap.data());
  const categoryIds = categoriesFor(at, shift);
  const states = await readStates(transaction, at.periodRef, shift.assignedMemberIds);
  transaction.update(shiftRef, { categoryIds });
  const { startsAt, endsAt, date } = shift;
  const moved = { startsAt: new Date(startsAt), endsAt: new Date(endsAt), date, categoryIds };
  writeStatesMoved(transaction, states, at.period.rules, shiftRef.id, moved, at.now);
}
