// How the admin screens name a shift on one line: the hours keep the page's direction, so
// 22:00–06:00 never flips beside a Hebrew word.
import { formatDayDate, formatTimeRange, type ShiftDoc } from '@shift-grid/rules';
import { isolateRtl } from '../i18n/index.ts';
import { nameOf } from '../member/shiftText.ts';

type Named = Parameters<typeof nameOf>[0];
type Names = { categories: Named; posts: Named };
type Hours = Pick<ShiftDoc, 'startLocal' | 'endLocal'>;

/** "22:00–06:00", isolated in the page's direction. */
export const hoursText = (shift: Hours): string =>
  isolateRtl(formatTimeRange(shift.startLocal, shift.endLocal));

/** The kind and hours, and the post: "night 22:00–06:00 · patrol". */
export function shiftSub(shift: ShiftDoc, names: Names): string {
  const kind = [nameOf(names.categories, shift.timeCategoryId), hoursText(shift)];
  return [kind.filter(Boolean).join(' '), nameOf(names.posts, shift.postId)]
    .filter(Boolean)
    .join(' · ');
}

/** The day first: "Thursday 10.12 · night 22:00–06:00 · patrol". */
export const shiftLine = (shift: ShiftDoc, names: Names): string =>
  `${formatDayDate(shift.date)} · ${shiftSub(shift, names)}`;
