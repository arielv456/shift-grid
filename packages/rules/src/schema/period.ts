// Periods, shifts and member states, stages. Every stored document has `v` and a parser.
import { z } from 'zod';
import { FEASIBILITY_CODES } from '../feasibility.ts';
import type { Override } from '../types.ts';
import { id, instant, localDate, localTime, name, ruleSet, V } from './common.ts';

export const PERIOD_STATUSES = ['draft', 'scheduled', 'active', 'closed', 'archived'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];
/** The statuses a member may read: an allow-list, never "not draft". */
export const PUBLISHED_STATUSES = ['scheduled', 'active', 'closed', 'archived'] as const;

export const STAGE_METHODS = ['open', 'rounds', 'preferences', 'auto', 'manual'] as const;
export type StageMethod = (typeof STAGE_METHODS)[number];

const MAX_ROUNDS = 20;
const MAX_PICKS = 50;
const MAX_TURN_MINUTES = 24 * 60;

const stageBase = { v: V, id, startsAt: instant, endsAt: instant };
/** One stage of a period's allocation plan; `params` depend on the method. */
export const stage = z.discriminatedUnion('method', [
  z.object({
    ...stageBase,
    method: z.literal('open'),
    params: z.object({ perMemberCap: z.number().int().min(1).max(MAX_PICKS).nullable() }),
  }),
  z.object({
    ...stageBase,
    method: z.literal('rounds'),
    params: z.object({
      rounds: z.number().int().min(1).max(MAX_ROUNDS),
      picksPerRound: z.number().int().min(1).max(MAX_PICKS),
      mode: z.enum(['parallel', 'turns']),
      turnMinutes: z.number().int().min(1).max(MAX_TURN_MINUTES),
      quietHours: z.object({ from: localTime, to: localTime }).nullable(),
      order: z.enum(['lottery', 'rotation']),
      orderBetweenRounds: z.enum(['same', 'reversed']),
    }),
  }),
  z.object({ ...stageBase, method: z.literal('preferences'), params: z.object({}) }),
  z.object({
    ...stageBase,
    method: z.literal('auto'),
    params: z.object({ scope: z.enum(['all', 'empty']) }),
  }),
  z.object({ ...stageBase, method: z.literal('manual'), params: z.object({}) }),
]);
export type Stage = z.infer<typeof stage>;

export const MAX_STAGES = 12;
export const recurrence = z.object({
  enabled: z.boolean(),
  createDaysBefore: z.number().int().min(1).max(60),
  autoPublish: z.boolean(),
});
export type Recurrence = z.infer<typeof recurrence>;

const period = z.object({
  v: V,
  orgId: id,
  name,
  startDate: localDate,
  endDate: localDate,
  status: z.enum(PERIOD_STATUSES),
  createdAt: instant,
  /** A uid, or `system` for a period the recurrence made (shows "created automatically"). */
  createdBy: z.string().min(1),
  publishedAt: instant.nullable(),
  closedAt: instant.nullable(),
  rules: ruleSet,
  stages: z.array(stage).max(MAX_STAGES),
  configVersion: z.number().int().min(0),
  feasibilityOk: z.boolean(),
  recurrence: recurrence.nullable(),
  /** When the dispatcher dealt with this period's successor; null = still to do. */
  recurredAt: instant.nullable().default(null),
  nextTransitionAt: instant.nullable(),
  nextPeriodId: id.nullable(),
  prevPeriodId: id.nullable(),
  /** [derived] places and how many are taken, for the periods list; kept by the functions that change shifts. */
  places: z.number().int().min(0),
  /** [derived] places taken when the period was last recomputed: an admin's edit or a status change. */
  taken: z.number().int().min(0).default(0),
});
export type Period = z.infer<typeof period>;
export const parsePeriod = (data: unknown): Period => period.parse(data);

const issue = z.object({
  code: z.enum(FEASIBILITY_CODES),
  severity: z.enum(['error', 'warning']),
  ruleId: id.optional(),
  memberId: id.optional(),
  postId: id.optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
});
const feasibilityDoc = z.object({
  v: V,
  orgId: id,
  checkedAt: instant,
  ok: z.boolean(),
  issues: z.array(issue),
});
export type FeasibilityDoc = z.infer<typeof feasibilityDoc>;
export const parseFeasibility = (data: unknown): FeasibilityDoc => feasibilityDoc.parse(data);

const limit = z.object({
  min: z.number().int().min(0).nullable(),
  max: z.number().int().min(0).nullable(),
});
/** A member's own limits for one period. */
const override = z.object({
  v: V,
  orgId: id,
  total: limit.optional(),
  quotas: z.record(id, limit).optional(),
  /** Free text by an admin; shown to admins and the member only. */
  reason: z.string().max(200).nullable(),
  by: z.string().min(1),
  at: instant,
});
export type OverrideDoc = z.infer<typeof override>;
export const parseOverride = (data: unknown): OverrideDoc => override.parse(data);

/** The limits of a stored override, as the engine reads them; null when there is none. */
export function overrideOf(stored: OverrideDoc | null): Override | null {
  if (stored === null) return null;
  return {
    ...(stored.total ? { total: stored.total } : {}),
    ...(stored.quotas ? { quotas: stored.quotas } : {}),
  };
}

export const ASSIGNMENT_SOURCES = ['pick', 'admin', 'auto', 'swap'] as const;
const assignment = z.object({
  id,
  memberId: id,
  displayName: name,
  source: z.enum(ASSIGNMENT_SOURCES),
  stageId: id.nullable(),
  round: z.number().int().min(1).nullable(),
  at: instant,
  by: z.string().min(1),
  // No exception flag here: members read this document, and an exception is admins-only. It lives in
  // `shifts/{id}/admin/overrides`; a flag stored by an earlier build is dropped on read.
});
export type Assignment = z.infer<typeof assignment>;

export const MAX_HEADCOUNT = 99;
const shift = z.object({
  v: V,
  orgId: id,
  periodId: id,
  shiftTypeId: id.nullable(),
  postId: id,
  /** The shift's time category; kept so the derived `categoryIds` can be recomputed. */
  timeCategoryId: id.nullable(),
  date: localDate,
  startsAt: instant,
  endsAt: instant,
  startLocal: localTime,
  endLocal: localTime,
  headcount: z.number().int().min(1).max(MAX_HEADCOUNT),
  categoryIds: z.array(id),
  assignments: z.array(assignment),
  assignedMemberIds: z.array(id),
  note: z.string().max(200).nullable(),
});
export type ShiftDoc = z.infer<typeof shift>;
export const parseShift = (data: unknown): ShiftDoc => shift.parse(data);

/** `shifts/{id}/admin/overrides`: what an admin knowingly allowed, per assignment. */
const shiftOverrides = z.object({
  v: V,
  orgId: id,
  byAssignment: z.record(
    id,
    z.object({
      overriddenRules: z.array(z.object({ code: z.string().min(1), ruleId: id.optional() })),
      reason: z.string().max(200).nullable(),
      exception: z.boolean(),
    }),
  ),
});
export type ShiftOverridesDoc = z.infer<typeof shiftOverrides>;
export const parseShiftOverrides = (data: unknown): ShiftOverridesDoc => shiftOverrides.parse(data);

/** `periods/{id}/admin/violations` [derived]: assignments that no longer fit the period, admins only. */
const violationsDoc = z.object({
  v: V,
  orgId: id,
  checkedAt: instant,
  violations: z.array(
    z.object({
      shiftId: id,
      assignmentId: id,
      memberId: id,
      code: z.string().min(1),
      ruleId: id.optional(),
    }),
  ),
  overHeadcount: z.array(
    z.object({
      shiftId: id,
      assigned: z.number().int(),
      headcount: z.number().int(),
      /** Who is on the shift, so only a cancel of one of them counts; older documents lack it. */
      assignmentIds: z.array(id).default([]),
    }),
  ),
  /** Assignments kept as one-time exceptions, for the overview; older documents lack it. */
  exceptions: z
    .array(
      z.object({
        shiftId: id,
        assignmentId: id,
        memberId: id,
        overriddenRules: z.array(z.object({ code: z.string().min(1), ruleId: id.optional() })),
      }),
    )
    .default([]),
});
export type ViolationsDoc = z.infer<typeof violationsDoc>;
export const parseViolationsDoc = (data: unknown): ViolationsDoc => violationsDoc.parse(data);

const memberState = z.object({
  v: V,
  orgId: id,
  items: z.array(
    z.object({
      assignmentId: id,
      shiftId: id,
      startsAt: instant,
      endsAt: instant,
      date: localDate,
      categoryIds: z.array(id),
      stageId: id.nullable(),
      round: z.number().int().min(1).nullable(),
      source: z.enum(ASSIGNMENT_SOURCES),
    }),
  ),
  complete: z.boolean(),
  missing: z.array(z.object({ ruleId: id, deficit: z.number().int().min(1) })),
  updatedAt: instant,
});
export type MemberStateDoc = z.infer<typeof memberState>;
export const parseMemberState = (data: unknown): MemberStateDoc => memberState.parse(data);
