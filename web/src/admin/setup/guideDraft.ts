// What the first-period guide holds before anything is saved: the steps only fill this draft, and
// the last step saves it in one go. It is kept in the tab's session storage, so a reload keeps the answers,
// and so are the parts already saved, so a retry after a failure goes on from where it stopped.
import { z } from 'zod';
import type { DatesValue } from '../periods/PeriodDates.tsx';
import type { RecurringShiftDraft } from '../recurring/recurringShift.ts';
import type { StageChoiceValue } from './StageChoice.tsx';

/** Raised whenever the stored shape changes: an older draft is dropped instead of misread. */
const DRAFT_VERSION = 1;

export type PendingShift = { key: number; draft: RecurringShiftDraft };

export type GuideDraft = {
  v: typeof DRAFT_VERSION;
  /** Null until step 1 is shown; the recurring shifts saved so far are taken out of the list. */
  shifts: PendingShift[] | null;
  dates: DatesValue | null;
  stage: StageChoiceValue;
  /** The self-cancel hours as typed; null while untouched, so the org's saved value shows. */
  cutoffText: string | null;
  /** The period, once made: the guide never makes a second one. */
  periodId: string | null;
  /** True once a create was sent: an OVERLAP answer may then be the period this guide made. */
  isCreateSent: boolean;
  hasSavedStage: boolean;
};

export const EMPTY_DRAFT: GuideDraft = {
  v: DRAFT_VERSION,
  shifts: null,
  dates: null,
  stage: 'open',
  cutoffText: null,
  periodId: null,
  isCreateSent: false,
  hasSavedStage: false,
};

const recurringSchema = z.object({
  typedName: z.string().nullable(),
  startLocal: z.string(),
  endLocal: z.string(),
  timeCategoryId: z.string(),
  isKindChosen: z.boolean(),
  postId: z.string(),
  daysOfWeek: z.array(z.number().int()),
  headcount: z.number().int(),
});

const draftSchema = z.object({
  v: z.literal(DRAFT_VERSION),
  shifts: z.array(z.object({ key: z.number().int(), draft: recurringSchema })).nullable(),
  dates: z
    .object({
      length: z.enum(['week', 'month', 'range']),
      startDate: z.string(),
      endDate: z.string(),
      typedName: z.string().nullable(),
    })
    .nullable(),
  stage: z.enum(['open', 'manual']),
  cutoffText: z.string().nullable(),
  periodId: z.string().nullable(),
  isCreateSent: z.boolean(),
  hasSavedStage: z.boolean(),
});

const keyOf = (orgId: string): string => `shift-grid:guide:${orgId}`;

export function loadDraft(orgId: string): GuideDraft {
  const stored = sessionStorage.getItem(keyOf(orgId));
  if (stored === null) return EMPTY_DRAFT;
  try {
    const parsed = draftSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : EMPTY_DRAFT;
  } catch (error) {
    // Unreadable text in storage is not the user's problem: the guide starts over.
    if (error instanceof SyntaxError) return EMPTY_DRAFT;
    throw error;
  }
}

export function storeDraft(orgId: string, draft: GuideDraft): void {
  sessionStorage.setItem(keyOf(orgId), JSON.stringify(draft));
}

export function clearDraft(orgId: string): void {
  sessionStorage.removeItem(keyOf(orgId));
}

/** The schema bound of an hours setting; 0 means "until the shift starts". */
export const MAX_CUTOFF_HOURS = 24 * 60;

/** The self-cancel hours the guide will save, or null while there is no valid value. */
export function cutoffHours(draft: GuideDraft, saved: number | null): number | null {
  const text = draft.cutoffText ?? (saved === null ? '' : String(saved));
  const hours = Number(text);
  return text.trim() !== '' && Number.isInteger(hours) && hours >= 0 && hours <= MAX_CUTOFF_HOURS
    ? hours
    : null;
}
