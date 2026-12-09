// How a shift reads on the member's screens: its day, its name and hours, its post and
// its calendar tags, and the inputs of the shared check that explains a blocked shift.
import {
  engineMember,
  formatInstantDayDate,
  formatDayDate,
  formatTimeRange,
  wallClock,
  type CheckInput,
  type Instant,
  type Picking,
  type ShiftDoc,
} from '@shift-grid/rules';
import { shiftFor } from '../data/engine.ts';
import type { Item } from '../data/useFirestore.ts';
import { isolate, isolateRtl, t } from '../i18n/index.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

type Named = Item<{ name: string }>[];

export const nameOf = (items: Named, id: string | null): string =>
  items.find((item) => item.id === id)?.data.name ?? '';

/** An instant as the day and the time in the org's zone, for "on {day} at {time}". */
export function dayAndTime(instant: Instant, timeZone: string): { day: string; time: string } {
  return { day: formatInstantDayDate(instant, timeZone), time: wallClock(instant, timeZone).time };
}

export type ShiftText = {
  day: string;
  /** The time category and the hours, e.g. evening 14:00–22:00. */
  title: string;
  /** The post and the calendar tags (Shabbat/holiday). */
  detail: string;
  /** The post alone, empty when the period has one post, for layouts that show the tags as chips. */
  post: string;
  /** The calendar tags alone (Shabbat/holiday), for layouts without the post (M04). */
  tags: string[];
  /** The time category alone, and the hours alone, for layouts that split them (M05). */
  category: string;
  time: string;
};

const tagsOf = (shift: ShiftDoc, data: MemberPeriodData): string[] =>
  shift.categoryIds
    .filter((id) => id !== shift.timeCategoryId)
    .map((id) => nameOf(data.categories, id))
    .filter((tag) => tag !== '');

/** The post tells shifts apart only when the period has more than one (as the preferences screen). */
export const hasSeveralPosts = (shifts: Item<ShiftDoc>[]): boolean =>
  new Set(shifts.map((item) => item.data.postId)).size > 1;

const postOf = (shift: ShiftDoc, data: MemberPeriodData): string[] =>
  hasSeveralPosts(data.shifts) ? [t('shift.post', { post: nameOf(data.posts, shift.postId) })] : [];

const isolateName = (name: string): string => (name === '' ? '' : isolate(name));

export function shiftText(shift: ShiftDoc, data: MemberPeriodData): ShiftText {
  const category = isolateName(nameOf(data.categories, shift.timeCategoryId));
  // The hours keep the page's direction, so 22:00–06:00 never flips beside a Hebrew word.
  const time = isolateRtl(formatTimeRange(shift.startLocal, shift.endLocal));
  const tags = tagsOf(shift, data).map(isolate);
  const post = postOf(shift, data).join('');
  return {
    day: formatDayDate(shift.date),
    title: [category, time].filter(Boolean).join(' '),
    detail: [post, ...tags].filter(Boolean).join(', '),
    post,
    category,
    time,
    tags,
  };
}

/** "Day, category hours" of a shift, for one line. */
export function shortLine(shift: ShiftDoc, data: MemberPeriodData): string {
  const text = shiftText(shift, data);
  return `${text.day}, ${text.title}`;
}

/** "Day, category hours, post", for a sheet's line. */
export function fullLine(shift: ShiftDoc, data: MemberPeriodData): string {
  const text = shiftText(shift, data);
  return [text.day, text.title, text.detail].filter(Boolean).join(', ');
}

/** The shared check's input for one shift, as the server builds it in `pickShift`. */
type CheckFor = {
  item: Item<ShiftDoc>;
  data: MemberPeriodData;
  memberId: string;
  picking: Picking;
  now: Instant;
};

export function checkInputFor({ item, data, memberId, picking, now }: CheckFor): CheckInput {
  return {
    rules: data.period.rules,
    override: data.override,
    shift: shiftFor(item, data.posts),
    member: engineMember(memberId, data.secret),
    held: data.held,
    adjacent: data.adjacent,
    // Is not computed yet, on the server either.
    otherOrgs: [],
    actor: 'member',
    now,
    picking,
  };
}
