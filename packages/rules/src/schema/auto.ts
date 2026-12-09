// The auto-assign documents: a member's marks for a preferences stage, and the drafts an admin runs
// Drafts are admins-only; a member's marks are theirs and the admins'.
import { z } from 'zod';
import { CHECK_CODES } from '../check.ts';
import { id, instant, V } from './common.ts';

/** The most shifts a period holds; a draft never lists more. */
const MAX_SHIFTS = 2000;
const MAX_MEMBERS = 500;
const MAX_REASONS = 20;

export const PREFERENCE_MARKS = ['prefer', 'can', 'cannot'] as const;

const preferences = z.object({
  v: V,
  orgId: id,
  /** shiftId → mark; a shift with no mark is `can`. */
  byShift: z.record(id, z.enum(PREFERENCE_MARKS)),
  updatedAt: instant,
});
export type PreferencesDoc = z.infer<typeof preferences>;
export const parsePreferences = (data: unknown): PreferencesDoc => preferences.parse(data);

export const DRAFT_STATUSES = ['draft', 'publishing', 'published', 'discarded'] as const;

/** Why a place stayed empty, or why publishing skipped a drafted assignment. */
export const DRAFT_REASON_CODES = [
  ...CHECK_CODES,
  'OTHER_ORG_OVERLAP',
  'CANNOT',
  'NOT_REACHED',
  'REMOVED',
  'NOT_ACTIVE_MEMBER',
  'NOT_FOUND',
] as const;
const reasonCode = z.enum(DRAFT_REASON_CODES);

const placement = z.object({ shiftId: id, memberId: id });

const draft = z.object({
  v: V,
  orgId: id,
  createdBy: id,
  createdAt: instant,
  scope: z.enum(['all', 'empty']),
  status: z.enum(DRAFT_STATUSES),
  /** False when the time limit cut the solve short: the best draft found, not proven best. */
  optimal: z.boolean(),
  assignments: z.array(placement).max(MAX_SHIFTS * 10),
  unassigned: z
    .array(
      z.object({
        shiftId: id,
        places: z.number().int().min(1),
        reasons: z
          .array(z.object({ code: reasonCode, count: z.number().int().min(1) }))
          .max(MAX_REASONS),
      }),
    )
    .max(MAX_SHIFTS),
  incomplete: z
    .array(
      z.object({
        memberId: id,
        missing: z
          .array(z.object({ ruleId: id, deficit: z.number().int().min(1) }))
          .max(MAX_REASONS),
      }),
    )
    .max(MAX_MEMBERS),
  /** Places the admin removed from the draft; their members show `REMOVED` for that shift. */
  removed: z
    .array(placement)
    .max(MAX_SHIFTS * 10)
    .default([]),
  /** Set while and after publishing: members whose assignments are written, so a retry resumes. */
  publishedMemberIds: z.array(id).max(MAX_MEMBERS),
  /** Drafted assignments publishing left out, each with the rule that stopped it. */
  skipped: z
    .array(placement.extend({ code: reasonCode, ruleId: id.optional() }))
    .max(MAX_SHIFTS * 10),
  publishedAt: instant.nullable(),
});
export type DraftDoc = z.infer<typeof draft>;
export const parseDraft = (data: unknown): DraftDoc => draft.parse(data);
