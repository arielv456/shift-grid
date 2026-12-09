// The guide's one save: the new recurring shifts, the self-cancel rule, the period, how members get
// shifts, and publishing — in that order, because the period takes its shifts from the recurring ones and
// publishing needs the rule and a stage. Each part is marked in the draft the moment it is saved, so a
// retry after a failure (or a reload) skips it and never makes a second shift type or period.
import { invariant, type Org } from '@shift-grid/rules';
import { call, type Answer } from '../../api/call.ts';
import type { OutcomeAnswer } from '../periods/decisions.ts';
import { periodNameOf } from '../periods/PeriodDates.tsx';
import {
  addRecurringShift,
  livePostsOf,
  nameOf,
  timeCategoriesOf,
} from '../recurring/recurringShift.ts';
import type { Outcome } from './GuideDone.tsx';
import { cutoffHours, type GuideDraft, type PendingShift } from './guideDraft.ts';
import type { GuideData, StepProps } from './GuideScreen.tsx';
import { manualStagePreset, openStagePreset } from './stagePreset.ts';

type CreateAnswer = Answer<{ periodId: string }, 'INVALID_DATES' | 'OVERLAP'>;
type PublishAnswer = Answer<object, string>;
export type SaveAnswer = Answer<{ periodId: string; outcome: Outcome }, string>;

type SaveContext = {
  orgId: string;
  org: Org;
  data: GuideData;
  /** The latest draft: each saved part changes it while the save goes on. */
  current: () => GuideDraft;
  onChange: StepProps['onChange'];
};

const withoutShift =
  (key: number) =>
  (draft: GuideDraft): GuideDraft => ({
    ...draft,
    shifts: (draft.shifts ?? []).filter((entry) => entry.key !== key),
  });

/** Saves one pending recurring shift, then takes it off the draft's list. */
async function saveShift(context: SaveContext, item: PendingShift, postId: string) {
  const { orgId, data, current, onChange } = context;
  const answer = await addRecurringShift(
    orgId,
    { ...item.draft, postId: item.draft.postId || postId },
    nameOf(item.draft, timeCategoriesOf(data.categories)),
    // A period made by an earlier attempt gets this shift's days too.
    current().periodId,
  );
  if (answer.ok) onChange(withoutShift(item.key));
  return answer;
}

async function saveShifts(context: SaveContext): Promise<Answer<object, string>> {
  // A new org has no post: the first recurring shift makes it, and the others use it.
  let postId = livePostsOf(context.data.posts)[0]?.id ?? '';
  for (const item of context.current().shifts ?? []) {
    const answer = await saveShift(context, item, postId);
    if (!answer.ok) return answer;
    postId = answer.postId;
  }
  return { ok: true };
}

async function saveCutoff(context: SaveContext): Promise<Answer<object, string>> {
  const { orgId, org } = context;
  const saved = org.settings.selfCancelCutoffHours;
  const hours = cutoffHours(context.current(), saved);
  if (hours === null || hours === saved) return { ok: true };
  const settings = { ...org.settings, selfCancelCutoffHours: hours };
  return call<Answer<object, string>>('updateOrg', { settings }, { orgId });
}

type PeriodFields = { name: string; startDate: string; endDate: string };
type Dates = NonNullable<GuideDraft['dates']>;

const createPeriod = (orgId: string, fields: PeriodFields) =>
  call<CreateAnswer>('createPeriod', { ...fields, copyStages: false }, { orgId });

const isOwnDraft =
  (fields: PeriodFields) =>
  ({ data: period }: GuideData['periods'][number]): boolean =>
    period.status === 'draft' &&
    period.name === fields.name &&
    period.startDate === fields.startDate &&
    period.endDate === fields.endDate;

type Lookup = { isCreateSent: boolean; data: GuideData; fields: PeriodFields };

/** The new period's ID; after a lost answer, the draft an earlier attempt made (its overlap). */
function periodIdOf(answer: CreateAnswer, { isCreateSent, data, fields }: Lookup): string | null {
  if (answer.ok) return answer.periodId;
  if (answer.code !== 'OVERLAP' || !isCreateSent) return null;
  return data.periods.find(isOwnDraft(fields))?.id ?? null;
}

async function savePeriod(context: SaveContext): Promise<Answer<{ periodId: string }, string>> {
  const { orgId, current, onChange } = context;
  const made = current().periodId;
  if (made !== null) return { ok: true, periodId: made };
  const { dates, isCreateSent } = current();
  invariant(dates !== null, 'the guide reaches its save only with dates');
  const fields = { name: periodNameOf(dates), startDate: dates.startDate, endDate: dates.endDate };
  onChange((draft) => ({ ...draft, isCreateSent: true }));
  const answer = await createPeriod(orgId, fields);
  const periodId = periodIdOf(answer, { isCreateSent, data: context.data, fields });
  if (periodId === null) return answer.ok ? { ok: false, code: 'NOT_FOUND' } : answer;
  onChange((draft) => ({ ...draft, periodId }));
  return { ok: true, periodId };
}

/** Worked out now, not when it was chosen, so the window never starts in the past. */
function presetFor(stage: GuideDraft['stage'], dates: Dates, timeZone: string) {
  const now = Date.now();
  return stage === 'open'
    ? openStagePreset(dates, now, timeZone)
    : manualStagePreset(dates, now, timeZone);
}

async function saveStage(context: SaveContext, periodId: string): Promise<OutcomeAnswer> {
  const { orgId, org, current, onChange } = context;
  const { dates, stage, hasSavedStage } = current();
  if (hasSavedStage) return { ok: true, status: 'saved' };
  invariant(dates !== null, 'the guide reaches its save only with dates');
  const stages = [presetFor(stage, dates, org.timezone)];
  const answer = await call<OutcomeAnswer>('updatePeriod', { periodId, stages }, { orgId });
  if (answer.ok) onChange((draft) => ({ ...draft, hasSavedStage: true }));
  return answer;
}

async function publish(orgId: string, periodId: string): Promise<SaveAnswer> {
  const send = (): Promise<PublishAnswer> =>
    call<PublishAnswer>('publishPeriod', { periodId }, { orgId });
  let answer = await send();
  // The period changed between the check and the publish: one more try sees the change.
  if (!answer.ok && answer.code === 'CHANGED') answer = await send();
  // NOT_DRAFT after a lost answer means the earlier attempt published it.
  if (answer.ok || answer.code === 'NOT_DRAFT') return { ok: true, periodId, outcome: 'published' };
  // The check refused it: the draft stays, and the done screen says what to fix.
  if (answer.code === 'NOT_FEASIBLE' || answer.code === 'NO_STAGES') {
    return { ok: true, periodId, outcome: 'refused' };
  }
  return answer;
}

export async function saveGuide(context: SaveContext, isPublishing: boolean): Promise<SaveAnswer> {
  const shifts = await saveShifts(context);
  if (!shifts.ok) return shifts;
  const cutoff = await saveCutoff(context);
  if (!cutoff.ok) return cutoff;
  const period = await savePeriod(context);
  if (!period.ok) return period;
  const stage = await saveStage(context, period.periodId);
  if (!stage.ok) return stage;
  if (!isPublishing) return { ok: true, periodId: period.periodId, outcome: 'draft' };
  return publish(context.orgId, period.periodId);
}
