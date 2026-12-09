// A recurring shift (stored as a shift type): the same hours on the same weekdays, added to every
// period. The period editor, the settings and the first-period guide all make one the same way:
// a post is made for the admins when the org has none, then the recurring shift, then — inside a period —
// its shifts for that period.
import {
  datesInRange,
  dayOfWeek,
  formatTimeRange,
  isCalendarDate,
  type Category,
  type Post,
  type ShiftType,
} from '@shift-grid/rules';
import { call, type Answer } from '../../api/call.ts';
import type { Item } from '../../data/useFirestore.ts';
import { isolate, isolateRtl, t, type MessageKey } from '../../i18n/index.ts';

export const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const MAX_PEOPLE = 99;

export type RecurringShiftDraft = {
  /** Null while the name follows the kind of shift; a typed name is kept. */
  typedName: string | null;
  startLocal: string;
  endLocal: string;
  timeCategoryId: string;
  /** False while the kind follows the start hour; true once the admins pick one. */
  isKindChosen: boolean;
  /** Empty when the org has no post yet: one is made on saving. */
  postId: string;
  daysOfWeek: number[];
  headcount: number;
};

/** The org's live time categories in their order (day, evening, night in the template). */
export function timeCategoriesOf(categories: Item<Category>[]): Item<Category>[] {
  return categories
    .filter((item) => item.data.kind === 'time' && item.data.archivedAt === null)
    .sort((a, b) => a.data.order - b.data.order);
}

export const livePostsOf = (posts: Item<Post>[]): Item<Post>[] =>
  posts.filter((item) => item.data.archivedAt === null);

const MORNING_FROM = 5;
const EVENING_FROM = 12;
const NIGHT_FROM = 20;
/** Day, evening and night, as the template orders them. */
const TEMPLATE_KINDS = 3;

/**
 * A first guess at the kind of shift from its start hour, for an org with the template's three kinds; the
 * admins change it with one tap. Categories have no hours of their own, so this is only a start.
 */
export function suggestedCategory(startLocal: string, timeCategories: Item<Category>[]): string {
  const hour = Number(startLocal.slice(0, 2));
  const first = timeCategories[0]?.id ?? '';
  if (timeCategories.length !== TEMPLATE_KINDS || !Number.isInteger(hour)) return first;
  const index = hour < MORNING_FROM || hour >= NIGHT_FROM ? 2 : hour < EVENING_FROM ? 0 : 1;
  return timeCategories[index]?.id ?? first;
}

export function nameOf(draft: RecurringShiftDraft, timeCategories: Item<Category>[]): string {
  return (
    draft.typedName ??
    timeCategories.find((item) => item.id === draft.timeCategoryId)?.data.name ??
    ''
  ).trim();
}

export function newDraft(
  timeCategories: Item<Category>[],
  posts: Item<Post>[],
  hours: { startLocal: string; endLocal: string },
): RecurringShiftDraft {
  return {
    typedName: null,
    ...hours,
    timeCategoryId: suggestedCategory(hours.startLocal, timeCategories),
    isKindChosen: false,
    postId: livePostsOf(posts)[0]?.id ?? '',
    daysOfWeek: [...DAYS],
    headcount: 1,
  };
}

/** A saved recurring shift as a draft, for editing it. */
export const draftOf = (shiftType: ShiftType): RecurringShiftDraft => ({
  typedName: shiftType.name,
  startLocal: shiftType.startLocal,
  endLocal: shiftType.endLocal,
  timeCategoryId: shiftType.timeCategoryId,
  isKindChosen: true,
  postId: shiftType.postId,
  daysOfWeek: shiftType.daysOfWeek,
  headcount: shiftType.headcount,
});

export const isComplete = (draft: RecurringShiftDraft, name: string): boolean =>
  name !== '' &&
  draft.timeCategoryId !== '' &&
  draft.daysOfWeek.length > 0 &&
  /^\d{2}:\d{2}$/.test(draft.startLocal) &&
  /^\d{2}:\d{2}$/.test(draft.endLocal) &&
  draft.startLocal !== draft.endLocal;

type SaveAnswer = Answer<{ id: string }, 'NOT_FOUND' | 'UNKNOWN_ID'>;
export type AddAnswer = Answer<{ shiftTypeId: string; postId: string; added: number }, string>;

/** Makes the org's first post when it has none, so a recurring shift never waits on a settings screen. */
async function ensurePost(orgId: string, postId: string): Promise<SaveAnswer> {
  if (postId !== '') return { ok: true, id: postId };
  const data = { name: t('recurring.defaultPost'), requiredQualificationIds: [] };
  return call<SaveAnswer>('saveCatalogueItem', { type: 'posts', data }, { orgId });
}

type ShiftTypeData = Pick<
  RecurringShiftDraft,
  'postId' | 'startLocal' | 'endLocal' | 'timeCategoryId' | 'daysOfWeek' | 'headcount'
> & { name: string };

/** The `data` of `saveCatalogueItem` for a recurring shift. */
export const shiftTypeData = (
  draft: RecurringShiftDraft,
  name: string,
  postId: string,
): ShiftTypeData => ({
  name,
  postId,
  startLocal: draft.startLocal,
  endLocal: draft.endLocal,
  timeCategoryId: draft.timeCategoryId,
  daysOfWeek: [...draft.daysOfWeek].sort((a, b) => a - b),
  headcount: draft.headcount,
});

const saveShiftType = (orgId: string, data: ShiftTypeData) =>
  call<SaveAnswer>('saveCatalogueItem', { type: 'shiftTypes', data }, { orgId });

/** Adds the recurring shift's own shifts to the period. */
const fillPeriod = (orgId: string, periodId: string, shiftTypeId: string) =>
  call<Answer<{ added: number }, string>>('regenerateShifts', { periodId, shiftTypeId }, { orgId });

/**
 * Saves a new recurring shift and, given a period, adds its shifts there (only its own).
 * Never throws; the first refusal is returned.
 */
export async function addRecurringShift(
  orgId: string,
  draft: RecurringShiftDraft,
  name: string,
  periodId: string | null,
): Promise<AddAnswer> {
  const post = await ensurePost(orgId, draft.postId);
  if (!post.ok) return post;
  const saved = await saveShiftType(orgId, shiftTypeData(draft, name, post.id));
  if (!saved.ok) return saved;
  const made = { shiftTypeId: saved.id, postId: post.id };
  if (periodId === null) return { ok: true, ...made, added: 0 };
  const filled = await fillPeriod(orgId, periodId, saved.id);
  return filled.ok ? { ok: true, ...made, added: filled.added } : filled;
}

export const DAY_KEYS: Record<(typeof DAYS)[number], MessageKey> = {
  0: 'days.short.0',
  1: 'days.short.1',
  2: 'days.short.2',
  3: 'days.short.3',
  4: 'days.short.4',
  5: 'days.short.5',
  6: 'days.short.6',
};

/** "Every day", or the short names of the weekdays in order. */
export function daysText(days: readonly number[]): string {
  if (days.length === DAYS.length) return t('days.all');
  return DAYS.filter((day) => days.includes(day))
    .map((day) => t(DAY_KEYS[day]))
    .join(', ');
}

/** "22:00–06:00 · every day · one person": a recurring shift's hours, days and people on one line. */
export function summaryText(shift: {
  startLocal: string;
  endLocal: string;
  daysOfWeek: readonly number[];
  headcount: number;
}): string {
  return [
    // The time range keeps the page's direction, as in the design; the days are isolated.
    isolateRtl(formatTimeRange(shift.startLocal, shift.endLocal)),
    isolate(daysText(shift.daysOfWeek)),
    t('periods.shifts.people', { count: shift.headcount }),
  ].join(', ');
}

/**
 * How many shifts a period of these dates gets from the live recurring shifts: one per recurring shift per
 * matching weekday, as the server makes them. A preview only; the server's count is the truth.
 */
export function shiftCountFor(
  shiftTypes: Item<ShiftType>[],
  startDate: string,
  endDate: string,
): number {
  const live = shiftTypes.filter((item) => item.data.archivedAt === null);
  return draftShiftCount(
    live.map((item) => item.data),
    startDate,
    endDate,
  );
}

/** The same count for recurring shifts not saved yet: the guide saves them only at its end. */
export function draftShiftCount(
  recurring: readonly { daysOfWeek: readonly number[] }[],
  startDate: string,
  endDate: string,
): number {
  if (!isCalendarDate(startDate) || !isCalendarDate(endDate) || endDate < startDate) return 0;
  let count = 0;
  for (const date of datesInRange(startDate, endDate)) {
    count += recurring.filter((item) => item.daysOfWeek.includes(dayOfWeek(date))).length;
  }
  return count;
}
