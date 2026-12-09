// An audit entry in words. The entry holds IDs only; names are resolved here, on read, so a
// full deletion needs no rewrite of the log: a member with no name left reads as a former member.
import { wallClock, type AuditEntry, type LocalDate } from '@shift-grid/rules';
import { t, type MessageKey } from '../../i18n/index.ts';

export type AuditLine = {
  /** The day in the org's zone: the log is grouped under a header per day. */
  date: LocalDate;
  /** `18:42` in the org's zone. */
  time: string;
  /** Who did it: a member's name, a former member, or the system. */
  actor: string;
  action: string;
  /** The members the entry is about, by name. */
  members: string[];
  /** A rule was bent knowingly: the A06 "rule bent" chip. */
  isOverridden: boolean;
};

const actionKey = (action: AuditEntry['action']): MessageKey => `log.action.${action}`;

export function actionLabel(action: AuditEntry['action']): string {
  return t(actionKey(action));
}

type Names = Map<string, string>;

export function auditLine(entry: AuditEntry, names: Names, timeZone: string): AuditLine {
  const clock = wallClock(entry.at, timeZone);
  const nameOf = (memberId: string): string => names.get(memberId) ?? t('reports.formerMember');
  const actor = entry.actorMemberId === null ? t('log.system') : nameOf(entry.actorMemberId);
  const overridden = entry.params.overriddenRules;
  return {
    date: clock.date,
    time: clock.time,
    actor,
    action: actionLabel(entry.action),
    members: entry.memberIds.filter((memberId) => memberId !== entry.actorMemberId).map(nameOf),
    isOverridden: Array.isArray(overridden) && overridden.length > 0,
  };
}
