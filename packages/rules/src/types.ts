// Shapes the rules engine works on. Plain data: the engine never reads a database.
import type { Instant, LocalDate } from './time/zone.ts';

export type Limit = { min: number | null; max: number | null };

/** A category selector: a shift matches when it carries at least one of the categories. */
export type Selector = string[];

export type Quota = { id: string; label: string; selector: Selector } & Limit;

export type RuleSet = {
  v: 1;
  /** Total shifts per member in the period. */
  total: Limit;
  quotas: Quota[];
  /** Minimum rest between two shifts of the same member, in hours. */
  restHours: number;
  /** No two shifts from the selector for one member on consecutive dates. */
  noConsecutive: { id: string; selector: Selector }[];
};

/** A per-member, per-period replacement of limits. */
export type Override = { total?: Limit; quotas?: Record<string, Limit> };

/** The rule ID used for the period total wherever a quota ID would appear. */
export const TOTAL_RULE_ID = 'total';

/** What the engine needs to know about a shift's time and categories. */
export type ShiftTime = {
  id: string;
  startsAt: Instant;
  endsAt: Instant;
  /** The local date of the start. */
  date: LocalDate;
  categoryIds: string[];
};

/** A shift the member already holds in this period. */
export type HeldShift = ShiftTime & {
  /** The stage the pick was made in; caps count these. */
  stageId: string | null;
};

/** The shift being checked. */
export type Shift = ShiftTime & {
  headcount: number;
  assignedMemberIds: string[];
  /** Qualifications the post requires; the member needs all of them. */
  requiredQualificationIds: string[];
};

export type Member = {
  id: string;
  qualificationIds: string[];
  /** Categories the member can't work. */
  restrictedCategoryIds: string[];
};

/** Reads a record by ID without ever returning something inherited (an ID may be any string). */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function matches(selector: Selector, categoryIds: string[]): boolean {
  return selector.some((categoryId) => categoryIds.includes(categoryId));
}
