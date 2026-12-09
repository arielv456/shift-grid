// What the period board works out from the period data: the filters, each shift's status for the
// member, the shifts a filter keeps, the line about the picking window, and the self-cancel rule's input
// for one shift, which also decides whether a pick can be undone.
import {
  boardStatus,
  effectiveRules,
  matches,
  memberStatus,
  selfCancelBlock,
  type BoardStatus,
  type Org,
  type Picking,
  type ShiftDoc,
} from '@shift-grid/rules';
import type { Item } from '../data/useFirestore.ts';
import { isolate, t } from '../i18n/index.ts';
import { checkInputFor, dayAndTime } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

export const ALL = 'all';
export const AVAILABLE = 'available';

export type FilterTab = { value: string; label: string };
export type BoardRow = { item: Item<ShiftDoc>; status: BoardStatus };

/** The filters: the missing quotas come from the rules, never a fixed list. */
export function filterTabs(data: MemberPeriodData): FilterTab[] {
  const effective = effectiveRules(data.period.rules, data.override);
  const missing = new Set(memberStatus(effective, data.held).missing.map((item) => item.ruleId));
  return [
    { value: ALL, label: t('board.all') },
    { value: AVAILABLE, label: t('board.available') },
    ...effective.quotas
      .filter((quota) => missing.has(quota.id))
      .map((quota) => ({ value: quota.id, label: quota.label })),
  ];
}

/** Every shift of the period in time order, with its status for the member. */
export function boardRows(
  data: MemberPeriodData,
  memberId: string,
  picking: Picking,
  now: number,
): BoardRow[] {
  return [...data.shifts]
    .sort((a, b) => a.data.startsAt - b.data.startsAt || a.id.localeCompare(b.id))
    .map((item) => ({
      item,
      status: boardStatus(checkInputFor({ item, data, memberId, picking, now })),
    }));
}

/** The rows a filter keeps: all of them, or the free ones (of the filter's quota, if it is one). */
export function visibleRows(rows: BoardRow[], filter: string, data: MemberPeriodData): BoardRow[] {
  const quota = data.period.rules.quotas.find((item) => item.id === filter);
  return rows.filter(
    ({ item, status }) =>
      filter === ALL ||
      (status.kind === 'free' && (!quota || matches(quota.selector, item.data.categoryIds))),
  );
}

/**
 * While picking is closed the line above the board says so once; a card then shows its places left, so it
 * still tells something. Null keeps the reason chip: no place left, or another rule blocks.
 */
export function closedPlaces(status: BoardStatus, shift: ShiftDoc): number | null {
  if (status.kind !== 'blocked' || status.failure.code !== 'PERIOD_CLOSED') return null;
  const left = shift.headcount - shift.assignedMemberIds.length;
  return left > 0 ? left : null;
}

/** Who is on a shift, each name isolated so a Hebrew and a Latin name never reorder. */
export const namesOf = (shift: ShiftDoc): string[] =>
  shift.assignments.map((assignment) => isolate(assignment.displayName));

/** When the running stage closes, when the next one opens, or that picking is closed. */
export function windowLine(data: MemberPeriodData, picking: Picking, timeZone: string): string {
  const stage = picking.open
    ? data.period.stages.find((item) => item.id === picking.stageId)
    : null;
  if (stage) return t('board.closes', dayAndTime(stage.endsAt, timeZone));
  if (!picking.open && picking.at !== null) {
    return t('board.opens', dayAndTime(picking.at, timeZone));
  }
  return t('board.closed');
}

type CancelRule = Parameters<typeof selfCancelBlock>[0];

/** The self-cancel rule's input for one of the member's shifts. */
export function cancelRuleFor(
  shift: ShiftDoc,
  data: MemberPeriodData,
  org: Org,
  now: number,
): CancelRule {
  return {
    period: data.period,
    timeZone: org.timezone,
    shiftStartsAt: shift.startsAt,
    cutoffHours: org.settings.selfCancelCutoffHours ?? 0,
    now,
  };
}
