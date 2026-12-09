// Every blocked pick says which rule stopped it, in three lengths: a chip on the board, the sheet's
// title, and the sentence under it. The engine gives a code with IDs and numbers; the names and
// times come from what the screen already reads.
import {
  CHECK_CODES,
  formatDayDate,
  formatTimeRange,
  wallClock,
  type CheckCode,
  type Failure,
} from '@shift-grid/rules';
import { errorText } from '../api/errors.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { dayAndTime, nameOf } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

export type Refusal = Pick<Failure, 'params'> & { code: string; ruleId?: string | undefined };
export type ReasonText = { chip: string; title: string; text: string };

const isCheckCode = (code: string): code is CheckCode =>
  (CHECK_CODES as readonly string[]).includes(code);

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** The day and hours of one of the member's shifts, wherever it is (this period or a neighbour). */
function shiftWhen(shiftId: string, data: MemberPeriodData, timeZone: string): [string, string] {
  const here = data.shifts.find((item) => item.id === shiftId)?.data;
  if (here) return [formatDayDate(here.date), formatTimeRange(here.startLocal, here.endLocal)];
  const other = [...data.held, ...data.adjacent].find((item) => item.id === shiftId);
  if (!other) return ['', ''];
  const start = wallClock(other.startsAt, timeZone).time;
  const end = wallClock(other.endsAt, timeZone).time;
  return [dayAndTime(other.startsAt, timeZone).day, formatTimeRange(start, end)];
}

/** The categories of a no-consecutive rule, by name: what "two … in a row" is about. */
function consecutiveLabel(ruleId: string | undefined, data: MemberPeriodData): string {
  const rule = data.period.rules.noConsecutive.find((item) => item.id === ruleId);
  return (rule?.selector ?? []).map((id) => nameOf(data.categories, id)).join(' / ');
}

const labelOf = (refusal: Refusal, data: MemberPeriodData): string =>
  refusal.code === 'CONSECUTIVE'
    ? consecutiveLabel(refusal.ruleId, data)
    : asText(refusal.params.label);

/** "On {day} at {time}" for an instant in the params; empty when there is none. */
function whenOf(value: unknown, timeZone: string): string {
  const at = asNumber(value);
  return at > 0 ? t('board.when', dayAndTime(at, timeZone)) : '';
}

type Values = Record<string, string | number>;

/** Every value any rule message may use; each message picks the ones it names. */
export function reasonValues(refusal: Refusal, data: MemberPeriodData, timeZone: string): Values {
  const { params } = refusal;
  const [day, hours] = shiftWhen(asText(params.shiftId), data, timeZone);
  return {
    qualification: nameOf(data.qualifications, asText(params.qualificationId)),
    category: nameOf(data.categories, asText(params.categoryId)),
    label: labelOf(refusal, data),
    cap: asNumber(params.cap),
    max: asNumber(params.max),
    restHours: asNumber(params.restHours),
    day,
    hours,
    when: whenOf(params.at, timeZone),
  };
}

/** The `blocked.*` sentence: a closed window says when it opens, when that is known. */
function sentenceKey(refusal: Refusal): MessageKey {
  if (refusal.code === 'STAGE_CAP' && typeof refusal.params.round === 'number') {
    return 'blocked.STAGE_CAP_round';
  }
  if (refusal.code !== 'PERIOD_CLOSED') return `blocked.${refusal.code}` as MessageKey;
  const hasAt = typeof refusal.params.at === 'number';
  if (refusal.params.reason === 'notYourTurn') {
    return hasAt ? 'blocked.PERIOD_CLOSED_notYourTurnAt' : 'blocked.PERIOD_CLOSED_notYourTurn';
  }
  return hasAt ? 'blocked.PERIOD_CLOSED_opensAt' : 'blocked.PERIOD_CLOSED';
}

export function reasonText(refusal: Refusal, data: MemberPeriodData, timeZone: string): ReasonText {
  if (!isCheckCode(refusal.code)) {
    // A code the board does not know (a newer server): the general sentence, never the raw code.
    return {
      chip: t('board.reason.other'),
      title: t('board.title.other'),
      text: errorText(refusal.code),
    };
  }
  const values = reasonValues(refusal, data, timeZone);
  return {
    chip: t(`board.reason.${refusal.code}`, values),
    title: t(`board.title.${refusal.code}`, values),
    text: t(sentenceKey(refusal), values),
  };
}
