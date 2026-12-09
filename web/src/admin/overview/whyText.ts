// For admins: why a member is "not eligible" for a shift, in the third person, with the names
// and times the screen already reads. The member's own screens say the same rules in the second person
// (member/reasons.ts).
import {
  formatDayDate,
  formatTimeRange,
  wallClock,
  type CheckCode,
  type Failure,
} from '@shift-grid/rules';
import { t, type MessageKey } from '../../i18n/index.ts';
import { dayAndTime, nameOf } from '../../member/shiftText.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

type Warning = Pick<Failure, 'params'> & { code: string; ruleId?: string | undefined };

/** The rules an admin can bend (5, 6, 8–13); window, place and cap codes never reach the list. */
const BENDABLE = new Set<string>([
  'NOT_QUALIFIED',
  'RESTRICTED',
  'TOTAL_MAX',
  'QUOTA_MAX',
  'RESERVE',
  'OVERLAP',
  'REST',
  'CONSECUTIVE',
] satisfies CheckCode[]);
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** Whose assignment, and on which post: what a reason names besides the rule. */
export type About = { memberId: string; postId: string };

/** The day and hours of the member's other shift, in this period or a neighbouring one. */
function otherShift(shiftId: string, memberId: string, data: AdminPeriodData, timeZone: string) {
  const here = data.shifts.find((item) => item.id === shiftId)?.data;
  if (here) return [formatDayDate(here.date), formatTimeRange(here.startLocal, here.endLocal)];
  const near = (data.adjacent.get(memberId) ?? []).find((item) => item.id === shiftId);
  if (!near) return ['', ''];
  const start = wallClock(near.startsAt, timeZone).time;
  const end = wallClock(near.endsAt, timeZone).time;
  return [dayAndTime(near.startsAt, timeZone).day, formatTimeRange(start, end)];
}

/** A rule's label: for "no consecutive", the kinds it joins. */
function labelOf(warning: Warning, data: AdminPeriodData): string {
  if (warning.code !== 'CONSECUTIVE') return asText(warning.params.label);
  const rule = data.period.rules.noConsecutive.find((item) => item.id === warning.ruleId);
  return (rule?.selector ?? []).map((id) => nameOf(data.categories, id)).join(' / ');
}

function whyValues(warning: Warning, about: About, data: AdminPeriodData, timeZone: string) {
  const { params } = warning;
  const [day = '', hours = ''] = otherShift(asText(params.shiftId), about.memberId, data, timeZone);
  return {
    qualification: nameOf(data.qualifications, asText(params.qualificationId)),
    post: nameOf(data.posts, about.postId),
    category: nameOf(data.categories, asText(params.categoryId)),
    label: labelOf(warning, data),
    max: asNumber(params.max),
    day,
    hours,
  };
}

/** One rule a member's assignment would bend, as a short phrase. */
export function whyText(
  warning: Warning,
  about: About,
  data: AdminPeriodData,
  timeZone: string,
): string {
  if (!BENDABLE.has(warning.code)) return t('gap.why.other');
  return t(`gap.why.${warning.code}` as MessageKey, whyValues(warning, about, data, timeZone));
}
