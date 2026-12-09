// What the auto-assign draft screen shows, worked out from the draft and the period. Pure, so
// it is tested without Firestore: the summary, the changes by day, which draft is the current one, which
// state the screen is in, and the reasons and missing quotas as text.
import {
  TOTAL_RULE_ID,
  type DRAFT_REASON_CODES,
  type DraftDoc,
  type LocalDate,
  type RuleSet,
  type ShiftDoc,
} from '@shift-grid/rules';
import { errorText } from '../../api/errors.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';

export type DraftReasonCode = (typeof DRAFT_REASON_CODES)[number];

/** `?scope=` preselects what a run fills: the overview's "auto-fill" asks for empty shifts only. */
export const SCOPE_PARAM = 'scope';

/** Every reason a place stayed empty or a drafted place was skipped; a new code fails the typecheck. */
export const REASON_KEYS: Record<DraftReasonCode, MessageKey> = {
  PERIOD_CLOSED: 'autoDraft.reason.PERIOD_CLOSED',
  SHIFT_STARTED: 'autoDraft.reason.SHIFT_STARTED',
  ALREADY_MINE: 'autoDraft.reason.ALREADY_MINE',
  FULL: 'autoDraft.reason.FULL',
  NOT_QUALIFIED: 'autoDraft.reason.NOT_QUALIFIED',
  RESTRICTED: 'autoDraft.reason.RESTRICTED',
  STAGE_CAP: 'autoDraft.reason.STAGE_CAP',
  TOTAL_MAX: 'autoDraft.reason.TOTAL_MAX',
  QUOTA_MAX: 'autoDraft.reason.QUOTA_MAX',
  RESERVE: 'autoDraft.reason.RESERVE',
  OVERLAP: 'autoDraft.reason.OVERLAP',
  REST: 'autoDraft.reason.REST',
  CONSECUTIVE: 'autoDraft.reason.CONSECUTIVE',
  OTHER_ORG_OVERLAP: 'autoDraft.reason.OTHER_ORG_OVERLAP',
  CANNOT: 'autoDraft.reason.CANNOT',
  NOT_REACHED: 'autoDraft.reason.NOT_REACHED',
  REMOVED: 'autoDraft.reason.REMOVED',
  NOT_ACTIVE_MEMBER: 'autoDraft.reason.NOT_ACTIVE_MEMBER',
  NOT_FOUND: 'autoDraft.reason.NOT_FOUND',
};

export const reasonText = (code: DraftReasonCode): string => t(REASON_KEYS[code]);

/** "assigned {n} of {N}": N is every empty place in scope — the drafted ones and those left empty. */
export function draftSummary(draft: DraftDoc): { assigned: number; total: number } {
  const assigned = draft.assignments.length;
  const left = draft.unassigned.reduce((sum, entry) => sum + entry.places, 0);
  return { assigned, total: assigned + left };
}

export type DraftRow = { shiftId: string; memberId: string; shift: ShiftDoc | null };
/** `date` is null for places whose shift was deleted since the run. */
export type DayGroup = { date: LocalDate | null; rows: DraftRow[] };

const byStart = (a: DraftRow, b: DraftRow): number =>
  (a.shift?.startsAt ?? 0) - (b.shift?.startsAt ?? 0) ||
  (a.shiftId < b.shiftId ? -1 : a.shiftId > b.shiftId ? 1 : 0) ||
  (a.memberId < b.memberId ? -1 : 1);

/** "the changes by day": the drafted places grouped by the shift's local date, in time order. */
export function changesByDay(
  assignments: DraftDoc['assignments'],
  shifts: Item<ShiftDoc>[],
): DayGroup[] {
  const byId = new Map(shifts.map((item) => [item.id, item.data]));
  const groups = new Map<LocalDate | null, DraftRow[]>();
  for (const { shiftId, memberId } of assignments) {
    const shift = byId.get(shiftId) ?? null;
    const date = shift?.date ?? null;
    groups.set(date, [...(groups.get(date) ?? []), { shiftId, memberId, shift }]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a < b ? -1 : a > b ? 1 : 0))
    .map(([date, rows]) => ({ date, rows: [...rows].sort(byStart) }));
}

const newest = (items: Item<DraftDoc>[]): Item<DraftDoc> | null =>
  items.reduce<Item<DraftDoc> | null>(
    (best, item) => (best === null || item.data.createdAt > best.data.createdAt ? item : best),
    null,
  );

/**
 * The draft the screen shows: one being published first (it must be finished), else the newest open one,
 * else the one this screen just published (its result), else none.
 */
export function currentDraft(
  open: Item<DraftDoc>[],
  followed: Item<DraftDoc> | null,
): Item<DraftDoc> | null {
  const publishing = open.filter((item) => item.data.status === 'publishing');
  const drafts = open.filter((item) => item.data.status === 'draft');
  return (
    newest(publishing) ??
    newest(drafts) ??
    (followed?.data.status === 'published' ? followed : null)
  );
}

export type LongKind = 'run' | 'publish';
/** A run or publish whose answer hasn't come; `fromDraftId` is the draft shown when it started. */
export type Pending = { kind: LongKind; startedAt: number; fromDraftId: string | null };
export type ScreenMode = 'empty' | 'running' | 'draft' | 'publishing' | 'published';

/**
 * A run is over once a new draft shows, a publish once the draft is published — even if the answer itself
 * was lost on the way (the listener is the source of truth).
 */
export function isPendingDone(pending: Pending, draft: Item<DraftDoc> | null): boolean {
  if (pending.kind === 'run') {
    return draft !== null && draft.id !== pending.fromDraftId && draft.data.status === 'draft';
  }
  return draft?.id === pending.fromDraftId && draft.data.status === 'published';
}

/** The last refusal of a run or publish, with the draft shown when it started. */
export type LongError = { kind: LongKind; code: string; fromDraftId: string | null };

/** A lost answer stops mattering once the listener shows the run or publish did happen. */
export function visibleError(
  error: LongError | null,
  draft: Item<DraftDoc> | null,
): LongError | null {
  if (error === null) return null;
  const isDone = isPendingDone({ ...error, startedAt: 0 }, draft);
  return error.code === 'NETWORK' && isDone ? null : error;
}

export function screenMode(pending: Pending | null, draft: Item<DraftDoc> | null): ScreenMode {
  const live = pending && !isPendingDone(pending, draft) ? pending : null;
  if (live?.kind === 'run') return 'running';
  if (live?.kind === 'publish' || draft?.data.status === 'publishing') return 'publishing';
  if (draft?.data.status === 'published') return 'published';
  if (draft?.data.status === 'draft') return 'draft';
  return 'empty';
}

/** The name of the rule a reason or a missing minimum points at: a quota's label, a no-consecutive pair. */
export function ruleLabel(
  ruleId: string | undefined,
  rules: RuleSet,
  categoryName: (id: string) => string,
): string {
  if (ruleId === undefined || ruleId === TOTAL_RULE_ID) return '';
  const quota = rules.quotas.find((item) => item.id === ruleId);
  if (quota) return quota.label;
  const pair = rules.noConsecutive.find((item) => item.id === ruleId);
  return (pair?.selector ?? []).map(categoryName).filter(Boolean).join(' / ');
}

/** A skipped place's reason, with the rule's name when the reason names one. */
export function skippedText(
  entry: { code: DraftReasonCode; ruleId?: string | undefined },
  rules: RuleSet,
  categoryName: (id: string) => string,
): string {
  const reason = reasonText(entry.code);
  const rule = ruleLabel(entry.ruleId, rules, categoryName);
  return rule === '' ? reason : t('autoDraft.reasonRule', { reason, rule });
}

/** What an incomplete member still misses, as the overview words it: a quota by name, or a number of shifts. */
export function missingText(
  missing: { ruleId: string; deficit: number }[],
  rules: RuleSet,
): string {
  return missing
    .map(({ ruleId, deficit }) => {
      const label = rules.quotas.find((item) => item.id === ruleId)?.label;
      return label === undefined
        ? t('overview.need.total', { count: deficit })
        : t('overview.need.quota', { count: deficit, label });
    })
    .join(' · ');
}

/** The members publishing will write to (and notify, once the period is published). */
export const affectedMembers = (draft: DraftDoc): number =>
  new Set(draft.assignments.map((item) => item.memberId)).size;

/** The drafted places publishing wrote: all but the skipped ones. */
function writtenOf(draft: DraftDoc): DraftDoc['assignments'] {
  const skipped = new Set(draft.skipped.map((item) => `${item.shiftId}/${item.memberId}`));
  return draft.assignments.filter((item) => !skipped.has(`${item.shiftId}/${item.memberId}`));
}

/** What publishing wrote, as the server counts it: drafted places minus skipped ones. */
export function publishedResult(draft: DraftDoc): { published: number; members: number } {
  return {
    published: draft.assignments.length - draft.skipped.length,
    members: new Set(writtenOf(draft).map((item) => item.memberId)).size,
  };
}

/** Written members who can be notified: a no-login member has no account to reach. */
export function notifiedMembers(draft: DraftDoc, withAccount: ReadonlySet<string>): number {
  const written = new Set(writtenOf(draft).map((item) => item.memberId));
  return [...written].filter((memberId) => withAccount.has(memberId)).length;
}

/** Members whose publishing is done, of all the draft's members: the progress of a publish. */
export function publishProgress(draft: DraftDoc): { done: number; total: number } {
  const total = affectedMembers(draft);
  return { done: Math.min(draft.publishedMemberIds.length, total), total };
}

const SECOND_MS = 1000;
const MINUTE_S = 60;

/** The time a run has taken so far, as m:ss. */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / SECOND_MS));
  const rest = String(seconds % MINUTE_S).padStart(2, '0');
  return `${String(Math.floor(seconds / MINUTE_S))}:${rest}`;
}

/** This screen's own words for the codes whose general text means something else here. */
const SCREEN_ERRORS: Partial<Record<string, MessageKey>> = {
  NOT_FOUND: 'autoDraft.error.NOT_FOUND',
  NOT_DRAFT: 'autoDraft.error.NOT_DRAFT',
  PERIOD_CLOSED: 'autoDraft.error.PERIOD_CLOSED',
  PUBLISHING: 'autoDraft.error.PUBLISHING',
};

/**
 * A refusal as text. A run or publish that got no answer may still be working on the server, so it is not
 * reported as "nothing was saved"; the listener shows the result when it lands.
 */
export function actionErrorText(code: string, kind: LongKind | 'edit'): string {
  if (code === 'NETWORK' && kind !== 'edit') return t('autoDraft.error.stillWorking');
  const key = SCREEN_ERRORS[code];
  return key === undefined ? errorText(code) : t(key);
}
