// The period as a list by day, for "share on WhatsApp" and the printable board: only shifts and the
// names of those assigned — never who hasn't completed, never phones. Names are the members'
// current names, resolved on read; someone who has left keeps the name on the assignment.
import { formatDayDate, formatTimeRange, type LocalDate, type ShiftDoc } from '@shift-grid/rules';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

export type BoardShift = {
  id: string;
  /** The time category and the hours, e.g. "night 22:00–06:00". */
  title: string;
  post: string;
  names: string[];
  openPlaces: number;
};

export type BoardDay = { date: LocalDate; day: string; shifts: BoardShift[] };

/** Earliest first; two at one time in a fixed order. */
export const byStart = (a: Item<ShiftDoc>, b: Item<ShiftDoc>): number =>
  a.data.startsAt - b.data.startsAt || a.id.localeCompare(b.id);

type Names = Map<string, string>;

function boardShift({ id, data: shift }: Item<ShiftDoc>, data: AdminPeriodData, names: Names) {
  const hours = formatTimeRange(shift.startLocal, shift.endLocal);
  return {
    id,
    title: [nameOf(data.categories, shift.timeCategoryId), hours].filter(Boolean).join(' '),
    post: nameOf(data.posts, shift.postId),
    names: shift.assignments.map((item) => names.get(item.memberId) ?? item.displayName),
    openPlaces: Math.max(0, shift.headcount - shift.assignments.length),
  };
}

export function boardDays(data: AdminPeriodData): BoardDay[] {
  const names = new Map(data.members.map((member) => [member.id, member.data.displayName]));
  const days = new Map<LocalDate, BoardDay>();
  for (const item of [...data.shifts].sort(byStart)) {
    const { date } = item.data;
    const day = days.get(date) ?? { date, day: formatDayDate(date), shifts: [] };
    day.shifts.push(boardShift(item, data, names));
    days.set(date, day);
  }
  return [...days.values()];
}

/** The ready text: a header line, then one line per shift, "{day} — {shift}: {names}". */
export function shareText(header: string, days: BoardDay[]): string {
  const lines = days.flatMap(({ day, shifts }) =>
    shifts.map((shift) =>
      t('overview.share.line', {
        day,
        shift: shift.title,
        names: shift.names.length > 0 ? shift.names.join(', ') : t('overview.share.free'),
      }),
    ),
  );
  return [header, '', ...lines].join('\n');
}
