// What every period function shares: reading the org's shift setup, turning shift types into the shifts
// of a period with their categories, and the members' own limits for a period.
import type {
  DocumentReference,
  Firestore,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import {
  addDays,
  datesInRange,
  dayOfWeek,
  holyWindows,
  InvariantError,
  overrideOf,
  parseCategory,
  parseHoliday,
  parseOverride,
  parseShiftType,
  ruleCategoryIds,
  shiftCategoryIds,
  shiftTimeOn,
  type Holiday,
  type HolyWindow,
  type Org,
  type Override,
  type Period,
  type RuleSet,
  type ShiftDoc,
  type ShiftType,
} from '@shift-grid/rules';

/** Bounds of every list this module reads (AGENTS.md); an org at the target scale is far below them. */
const MAX_SHIFT_TYPES = 200;
const MAX_CATEGORIES = 100;
const MAX_HOLIDAYS = 400;
export const MAX_SHIFTS = 2000;
export const MAX_MEMBERS = 500;
/** A period is a week, a month or any range; three months is the most one period may span. */
export const MAX_PERIOD_DAYS = 92;
/** Firestore's limit for one batch is 500 writes. */
const BATCH = 400;

type Ref = DocumentReference;
/** A period of an org at one instant, before it is read; `now` comes from the caller. */
export type PeriodRefAt = { db: Firestore; org: Org; periodRef: Ref; now: number };
/** The same, with the period as read. */
export type PeriodAt = PeriodRefAt & { period: Period };
export type DateRange = { startDate: string; endDate: string };

export type Setup = {
  /** Live shift types only. */
  shiftTypes: { id: string; data: ShiftType }[];
  /** The org's Shabbat/holiday category, or null when the org has none. */
  calendarCategoryId: string | null;
  calendar: { date: string; kind: 'erev' | 'chag'; enabled: boolean }[];
};
type Snaps = QuerySnapshot;

/** The org's shift types, calendar category and holiday calendar. */
export async function loadSetup(db: Firestore, orgId: string): Promise<Setup> {
  const org = db.doc(`orgs/${orgId}`);
  const [types, categories, holidays] = await Promise.all([
    org.collection('shiftTypes').limit(MAX_SHIFT_TYPES).get(),
    org.collection('categories').limit(MAX_CATEGORIES).get(),
    org.collection('holidays').limit(MAX_HOLIDAYS).get(),
  ]);
  return {
    shiftTypes: liveShiftTypes(types),
    calendarCategoryId: calendarCategoryOf(categories),
    calendar: holidays.docs.map((doc) => calendarDay(parseHoliday(doc.data()))),
  };
}

const calendarDay = ({ date, kind, enabled }: Holiday): Setup['calendar'][number] => ({
  date,
  kind,
  enabled,
});

const liveShiftTypes = (types: Snaps): Setup['shiftTypes'] =>
  types.docs
    .map((doc) => ({ id: doc.id, data: parseShiftType(doc.data()) }))
    .filter((type) => type.data.archivedAt === null);

function calendarCategoryOf(categories: Snaps): string | null {
  const calendarCategory = categories.docs.find((doc) => {
    const category = parseCategory(doc.data());
    return category.system === 'shabbatHoliday' && category.archivedAt === null;
  });
  return calendarCategory?.id ?? null;
}

/** The holy windows around a range of dates, from the org's settings and calendar. */
export function windowsFor(org: Org, setup: Setup, range: DateRange): HolyWindow[] {
  return holyWindows({
    shabbat: org.settings.shabbat,
    holiday: org.settings.holiday,
    calendar: setup.calendar,
    // A day on each side: a shift belongs to the date it starts on, and a window may begin the day before.
    range: { from: addDays(range.startDate, -1), to: addDays(range.endDate, 1) },
    timeZone: org.timezone,
  });
}

export type NewShift = { id: string; data: Omit<ShiftDoc, 'startsAt' | 'endsAt'> & Times };
type Times = { startsAt: Date; endsAt: Date };

export type ShiftPlan = {
  shiftTypeId: string | null;
  postId: string;
  timeCategoryId: string | null;
  date: string;
  startLocal: string;
  endLocal: string;
  headcount: number;
  note: string | null;
};

/** Where new shifts go: their org and period, the holy windows around it and the calendar category. */
export type ShiftContext = {
  ids: { orgId: string; periodId: string };
  org: Org;
  windows: HolyWindow[];
  calendarCategoryId: string | null;
};

export const shiftContext = (
  org: Org,
  periodId: string,
  setup: Setup,
  range: DateRange,
): ShiftContext => ({
  ids: { orgId: org.orgId, periodId },
  org,
  windows: windowsFor(org, setup, range),
  calendarCategoryId: setup.calendarCategoryId,
});

/** The plan's own fields and only those: a caller may pass a wider object. */
const plannedFields = (plan: ShiftPlan): ShiftPlan => ({
  shiftTypeId: plan.shiftTypeId,
  postId: plan.postId,
  timeCategoryId: plan.timeCategoryId,
  date: plan.date,
  startLocal: plan.startLocal,
  endLocal: plan.endLocal,
  headcount: plan.headcount,
  note: plan.note,
});

/** Null for hours that have no length on that date (both inside the skipped hour of a clock change). */
function timeOn(plan: ShiftPlan, timeZone: string): { startsAt: number; endsAt: number } | null {
  try {
    return shiftTimeOn(plan.date, plan, timeZone);
  } catch (error) {
    if (error instanceof InvariantError) return null;
    throw error;
  }
}

/** The stored form of one shift: its instants in the org's time zone and its derived categories. */
export function shiftData(where: ShiftContext, plan: ShiftPlan): NewShift['data'] | null {
  const time = timeOn(plan, where.org.timezone);
  if (time === null) return null;
  const at = { startsAt: time.startsAt, timeCategoryId: plan.timeCategoryId };
  return {
    v: 1,
    ...where.ids,
    ...plannedFields(plan),
    startsAt: new Date(time.startsAt),
    endsAt: new Date(time.endsAt),
    categoryIds: shiftCategoryIds(at, where.windows, where.calendarCategoryId),
    assignments: [],
    assignedMemberIds: [],
  };
}

/**
 * One shift per live shift type per matching date of the period. The ID is made of the type and
 * the date, so generating twice never makes a second copy of a shift.
 */
function generatedShifts(
  ids: { orgId: string; periodId: string },
  period: DateRange,
  org: Org,
  setup: Setup,
): NewShift[] {
  const where = shiftContext(org, ids.periodId, setup, period);
  const dates = datesInRange(period.startDate, period.endDate);
  return dates.flatMap((date) => shiftsOn(where, setup.shiftTypes, date));
}

function shiftsOn(where: ShiftContext, types: Setup['shiftTypes'], date: string): NewShift[] {
  return types
    .filter((type) => type.data.daysOfWeek.includes(dayOfWeek(date)))
    .flatMap((type) => {
      const data = shiftData(where, planOf(type, date));
      return data === null ? [] : [{ id: `${type.id}_${date}`, data }];
    });
}

const planOf = ({ id, data }: Setup['shiftTypes'][number], date: string): ShiftPlan => ({
  shiftTypeId: id,
  postId: data.postId,
  timeCategoryId: data.timeCategoryId,
  date,
  startLocal: data.startLocal,
  endLocal: data.endLocal,
  headcount: data.headcount,
  note: null,
});

/** Creates the shifts that do not exist yet; returns how many were added. Safe to run again. */
async function writeMissingShifts(periodRef: Ref, shifts: NewShift[]): Promise<number> {
  let added = 0;
  for (let start = 0; start < shifts.length; start += BATCH) {
    added += await writeMissingPart(periodRef, shifts.slice(start, start + BATCH));
  }
  return added;
}

async function writeMissingPart(periodRef: Ref, part: NewShift[]): Promise<number> {
  const db = periodRef.firestore;
  const refs = part.map((shift) => periodRef.collection('shifts').doc(shift.id));
  const existing = await db.getAll(...refs);
  const missing = part.flatMap((shift, index) => {
    const ref = refs[index];
    return ref && existing[index]?.exists === false ? [{ ref, data: shift.data }] : [];
  });
  const batch = db.batch();
  for (const { ref, data } of missing) batch.create(ref, data);
  await batch.commit();
  return missing.length;
}

/** The shifts the period lacks from the org's live shift types; returns how many were added. */
export async function addMissingShifts(
  periodRef: Ref,
  org: Org,
  range: DateRange,
  setup?: Setup,
): Promise<number> {
  const loaded = setup ?? (await loadSetup(periodRef.firestore, org.orgId));
  const ids = { orgId: org.orgId, periodId: periodRef.id };
  return writeMissingShifts(periodRef, generatedShifts(ids, range, org, loaded));
}

/** Each member's own limits for the period, by member ID. */
export async function overridesOf(periodRef: Ref): Promise<Record<string, Override>> {
  const snap = await periodRef.collection('overrides').limit(MAX_MEMBERS).get();
  return Object.fromEntries(
    snap.docs.map((doc) => [doc.id, overrideOf(parseOverride(doc.data())) ?? {}]),
  );
}

/** A rule may only name live categories of the org; read inside the transaction when one is given. */
export async function namesUnknownCategory(
  orgRef: Ref,
  rules: RuleSet,
  transaction?: Transaction,
): Promise<boolean> {
  const wanted = ruleCategoryIds(rules).map((id) => orgRef.collection('categories').doc(id));
  if (wanted.length === 0) return false;
  const snaps = transaction
    ? await transaction.getAll(...wanted)
    : await orgRef.firestore.getAll(...wanted);
  return snaps.some((item) => !item.exists || item.get('archivedAt') !== null);
}
