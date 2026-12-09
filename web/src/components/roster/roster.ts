// The period board as a roster sheet: a row per day and a column per time category, when the
// period's shifts fit one — a single post and at most one shift of a category a day. Otherwise null, and the
// board stays a card list. Pure: the board's rows in, the table out.
import {
  addDays,
  dayOfWeek,
  dayPartOf,
  formatTimeRange,
  type DayPart,
  type LocalDate,
  type LocalTime,
  type ShiftDoc,
} from '@shift-grid/rules';
import type { Item } from '../../data/useFirestore.ts';

/** What a roster cell holds: a shift, and whatever else the screen keeps with it. */
/** "06:00–14:00" as "06–14" when both ends are on the hour; anything else as it is. */
export function shortHours(hours: string): string {
  const match = /^(\d{2}):00(\D+)(\d{2}):00$/.exec(hours);
  return match ? `${match[1] ?? ''}${match[2] ?? ''}${match[3] ?? ''}` : hours;
}

export type RosterRow = { item: Item<ShiftDoc> };

export type RosterColumn = {
  categoryId: string;
  part: DayPart;
  /** The hours, when every shift of the column has the same ones; otherwise each cell shows its own. */
  hours: string | null;
};
export type RosterDay<Row extends RosterRow = RosterRow> = {
  date: string;
  /** One per column: the shift, or null when there is none that day or the filter hides it. */
  cells: (Row | null)[];
  /** The calendar tags every shift of the day carries (Shabbat/holiday): the day's label shows them. */
  sharedTagIds: string[];
};
/** A week of the roster, from its Sunday: one table each, however long the period. */
export type RosterWeek<Row extends RosterRow = RosterRow> = {
  start: LocalDate;
  days: RosterDay<Row>[];
};
export type Roster<Row extends RosterRow = RosterRow> = {
  columns: RosterColumn[];
  weeks: RosterWeek<Row>[];
};

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
// The board's day starts at 05:00, so a night shift sorts after the evening one.
const BOARD_DAY_STARTS_AT = 5 * MINUTES_PER_HOUR;

const keyOf = (date: string, categoryId: string | null): string => `${date}|${categoryId ?? ''}`;
const shiftKey = (shift: ShiftDoc): string => keyOf(shift.date, shift.timeCategoryId);
const tagIdsOf = (shift: ShiftDoc): string[] =>
  shift.categoryIds.filter((id) => id !== shift.timeCategoryId);

function minutesInBoardDay(local: LocalTime): number {
  const minutes = Number(local.slice(0, 2)) * MINUTES_PER_HOUR + Number(local.slice(3, 5));
  return minutes < BOARD_DAY_STARTS_AT ? minutes + MINUTES_PER_DAY : minutes;
}

/** One post, every shift in a time category, and no two shifts of one category on the same day. */
export function fitsRoster(shifts: ShiftDoc[]): boolean {
  const posts = new Set(shifts.map((shift) => shift.postId));
  const keys = new Set(shifts.map(shiftKey));
  const hasCategories = shifts.every((shift) => shift.timeCategoryId !== null);
  return shifts.length > 0 && posts.size === 1 && keys.size === shifts.length && hasCategories;
}

function columnOf(categoryId: string, shifts: ShiftDoc[]): RosterColumn {
  const [first] = [...shifts].sort(
    (a, b) => minutesInBoardDay(a.startLocal) - minutesInBoardDay(b.startLocal),
  );
  const hours = new Set(shifts.map((shift) => formatTimeRange(shift.startLocal, shift.endLocal)));
  const [only] = hours;
  return {
    categoryId,
    part: dayPartOf(first?.startLocal ?? '00:00'),
    hours: hours.size === 1 && only !== undefined ? only : null,
  };
}

const earliest = (shifts: ShiftDoc[]): number =>
  Math.min(...shifts.map((shift) => minutesInBoardDay(shift.startLocal)));

function columnsOf(shifts: ShiftDoc[]): RosterColumn[] {
  const byCategory = Map.groupBy(shifts, (shift) => shift.timeCategoryId ?? '');
  return [...byCategory.entries()]
    .sort(([, a], [, b]) => earliest(a) - earliest(b))
    .map(([categoryId, ofCategory]) => columnOf(categoryId, ofCategory));
}

function sharedTags(shifts: ShiftDoc[]): string[] {
  const [first, ...rest] = shifts.map(tagIdsOf);
  return (first ?? []).filter((id) => rest.every((tags) => tags.includes(id)));
}

type DayInput<Row> = { date: string; columns: RosterColumn[]; shown: Map<string, Row> };

function dayOf<Row extends RosterRow>(
  { date, columns, shown }: DayInput<Row>,
  shifts: ShiftDoc[],
): RosterDay<Row> {
  return {
    date,
    cells: columns.map((column) => shown.get(keyOf(date, column.categoryId)) ?? null),
    sharedTagIds: sharedTags(shifts.filter((shift) => shift.date === date)),
  };
}

/** The Sunday a date's week starts on. */
const weekOf = (date: LocalDate): LocalDate => addDays(date, -dayOfWeek(date));

/** Consecutive days grouped by week, so a month-long period stays seven columns wide on a desktop. */
function weeksOf<Row extends RosterRow>(days: RosterDay<Row>[]): RosterWeek<Row>[] {
  const byWeek = Map.groupBy(days, (day) => weekOf(day.date));
  return [...byWeek.entries()].map(([start, ofWeek]) => ({ start, days: ofWeek }));
}

const DAYS_IN_WEEK = 7;

/**
 * A week as seven slots, Sunday to Saturday, a day outside the period or hidden by the filter left null: on a
 * desktop every week's columns line up, and a short first or last week does not stretch its days.
 */
export function weekSlots<Row extends RosterRow>(week: RosterWeek<Row>): (RosterDay<Row> | null)[] {
  return Array.from(
    { length: DAYS_IN_WEEK },
    (_, weekday) => week.days.find((day) => dayOfWeek(day.date) === weekday) ?? null,
  );
}

/** The roster of the board, or null when its shifts do not fit one. A day with nothing shown is left out. */
export function rosterOf<Row extends RosterRow>(rows: Row[], visible: Row[]): Roster<Row> | null {
  const shifts = rows.map(({ item }) => item.data);
  if (!fitsRoster(shifts)) return null;
  const columns = columnsOf(shifts);
  const shown = new Map(visible.map((row) => [shiftKey(row.item.data), row]));
  const dates = [...new Set(shifts.map((shift) => shift.date))].sort();
  const days = dates.map((date) => dayOf({ date, columns, shown }, shifts));
  return { columns, weeks: weeksOf(days.filter((day) => day.cells.some((cell) => cell !== null))) };
}
