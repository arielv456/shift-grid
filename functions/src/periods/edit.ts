// Editing a period: its name, stages, rules and recurrence, and deciding about assignments that stopped
// fitting. Rules stay editable after publishing.
import type { Transaction } from 'firebase-admin/firestore';
import {
  changedRuleValues,
  MAX_STAGES,
  name,
  parsePeriod,
  recurrence,
  ruleSet,
  stage,
  stagesProblem,
  type Period,
  type PeriodStatus,
  type RuleValues,
  type StageProblem,
  type ViolationsResult,
} from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs, type Acting } from '../lib/acting.ts';
import {
  finish,
  withMember,
  type Answer,
  type Failure,
  type MemberContext,
} from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { refreshStates } from './assignments.ts';
import { docId, editablePeriod, statusFields, storedStages, type StatusFields } from './core.ts';
import { periodViolations } from './findings.ts';
import {
  applyResolutions,
  decideAll,
  outcomeOf,
  resolutionsInput,
  type Deciding,
  type Outcome,
  type Undecided,
} from './resolutions.ts';
import { namesUnknownCategory, type PeriodAt } from './store.ts';
import { refreshDerived } from './violations.ts';

const SECTIONS = ['name', 'stages', 'rules', 'recurrence'] as const;
const updateInput = z.object({
  periodId: docId,
  name: name.optional(),
  stages: z.array(stage).max(MAX_STAGES).optional(),
  rules: ruleSet.optional(),
  recurrence: recurrence.nullable().optional(),
  resolutions: resolutionsInput.optional(),
});
type UpdateInput = z.infer<typeof updateInput>;
type Section = (typeof SECTIONS)[number];

export type UpdatePeriodAnswer = Answer<
  Outcome,
  'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'NOTHING_TO_SAVE' | 'UNKNOWN_ID' | StageProblem
>;
type LiveCode = 'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'UNKNOWN_ID';

export const updatePeriod = withMember('admin', {
  input: updateInput,
  rateLimit: GENERAL_LIMIT,
  handler: updatePeriodAs,
});

async function updatePeriodAs(
  context: MemberContext,
  input: UpdateInput,
): Promise<UpdatePeriodAnswer> {
  const sections = SECTIONS.filter((key) => input[key] !== undefined);
  if (sections.length === 0) return { ok: false, code: 'NOTHING_TO_SAVE' };
  const editable = await editablePeriod(context, input.periodId);
  if (!editable.ok) return editable;
  const updating: Updating = { context, at: editable.at, input, sections };
  const stopped = (await checkUpdate(editable.at, input)) ?? (await decideFirst(updating));
  return stopped ?? saveUpdate(updating);
}

async function saveUpdate(updating: Updating): Promise<UpdatePeriodAnswer> {
  const { at, input } = updating;
  const answer = await at.db.runTransaction((transaction) => saveIn(transaction, updating));
  if (answer.ok) await afterUpdate(at, input);
  return answer;
}

async function checkUpdate(
  at: PeriodAt,
  input: UpdateInput,
): Promise<Failure<StageProblem | 'UNKNOWN_ID'> | null> {
  const problem = input.stages ? stagesProblem(input.stages) : null;
  if (problem) return { ok: false, code: problem };
  // Checked before any decision is carried out: a refused edit must not have cancelled anyone.
  const orgRef = at.db.doc(`orgs/${at.org.orgId}`);
  const isUnknown = input.rules !== undefined && (await namesUnknownCategory(orgRef, input.rules));
  return isUnknown ? { ok: false, code: 'UNKNOWN_ID' } : null;
}

const byRuleChange = (context: MemberContext, at: PeriodAt, found: ViolationsResult): Deciding => ({
  context,
  periodRef: at.periodRef,
  found,
  template: 'shift.cancelledByRuleChange',
});

/** On a published period, new rules are saved only once every assignment they break is decided. */
async function decideFirst({ context, at, input }: Updating): Promise<Undecided> {
  if (!input.rules || at.period.status === 'draft') return null;
  const found = await periodViolations(at, { rules: input.rules });
  return decideAll(byRuleChange(context, at, found), input.resolutions);
}

type Updating = { context: MemberContext; at: PeriodAt; input: UpdateInput; sections: Section[] };
/** The period before and after the edit, and the status it moves to (a draft stays a draft). */
type Change = {
  period: Period;
  next: Period;
  edits: Partial<Period>;
  transition: StatusFields | null;
  status: PeriodStatus;
};

async function saveIn(transaction: Transaction, updating: Updating): Promise<UpdatePeriodAnswer> {
  const live = await readLive(transaction, updating);
  if (!live.ok) return live;
  const change = changeOf(updating, live.period);
  transaction.update(updating.at.periodRef, storedEdits(updating.input, change));
  const acting = { transaction, context: updating.context, now: updating.at.now };
  auditUpdate(acting, updating, change);
  return finish<UpdatePeriodAnswer>(transaction, updating.context, { ok: true, status: 'saved' });
}

type Live = { ok: true; period: Period } | Failure<LiveCode>;

async function readLive(transaction: Transaction, { at, input }: Updating): Promise<Live> {
  const snap = await transaction.get(at.periodRef);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(snap.data());
  if (period.status === 'archived') return { ok: false, code: 'PERIOD_ARCHIVED' };
  const orgRef = at.db.doc(`orgs/${at.org.orgId}`);
  const isUnknown =
    input.rules !== undefined && (await namesUnknownCategory(orgRef, input.rules, transaction));
  return isUnknown ? { ok: false, code: 'UNKNOWN_ID' } : { ok: true, period };
}

function changeOf({ at, input }: Updating, period: Period): Change {
  const edits = editsOf(input, period);
  const next: Period = { ...period, ...edits };
  const transition = period.status === 'draft' ? null : statusFields(next, at.org.timezone, at.now);
  return { period, next, edits, transition, status: transition?.status ?? 'draft' };
}

/** The fields the input changes. */
function editsOf(input: UpdateInput, period: Period): Partial<Period> {
  const isSwitchedOn = input.recurrence?.enabled === true && period.recurrence?.enabled !== true;
  return {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.stages ? { stages: input.stages } : {}),
    ...(input.rules ? { rules: input.rules } : {}),
    ...(input.recurrence === undefined ? {} : { recurrence: input.recurrence }),
    // Switching the recurrence on again asks for a successor again.
    ...(isSwitchedOn ? { recurredAt: null } : {}),
  };
}

const storedEdits = (input: UpdateInput, change: Change) => ({
  ...change.edits,
  ...(input.stages ? { stages: storedStages(input.stages) } : {}),
  ...versionBump(input, change.period),
  ...(change.transition ?? {}),
});

/** Only edits that change what a pick is checked against move the version. */
const versionBump = (input: UpdateInput, period: Period) =>
  input.stages || input.rules ? { configVersion: period.configVersion + 1 } : {};

type Flat = Record<string, string | number | boolean | null | string[]>;
type Logged = Record<string, Flat[string] | RuleValues[string]>;

function auditUpdate(acting: Acting, { at, input, sections }: Updating, change: Change): void {
  auditAs(acting, {
    action: 'period.update',
    periodId: at.periodRef.id,
    params: { sections: [...sections] },
    ...auditValues(input, change),
  });
}

function auditValues(input: UpdateInput, { period, next, status }: Change) {
  const rules = input.rules
    ? changedRuleValues(period.rules, input.rules)
    : { before: {}, after: {} };
  const isMoved = status !== period.status;
  const side = (ruleSide: RuleValues, shown: Period, shownStatus: PeriodStatus): Logged => ({
    ...ruleSide,
    ...(input.stages ? stageValues(shown) : {}),
    ...(isMoved ? { status: shownStatus } : {}),
  });
  return {
    before: side(rules.before, period, period.status),
    after: side(rules.after, next, status),
  };
}

const stageValues = (period: Pick<Period, 'stages'>): Flat =>
  Object.fromEntries(
    period.stages.flatMap((item): [string, string | number][] => [
      [`stage.${item.id}.method`, item.method],
      [`stage.${item.id}.startsAt`, item.startsAt],
      [`stage.${item.id}.endsAt`, item.endsAt],
    ]),
  );

async function afterUpdate(at: PeriodAt, input: UpdateInput): Promise<void> {
  if (input.rules) await refreshStates(at.db, at.periodRef, at.now);
  await refreshDerived(at.db, at.org, at.periodRef, at.now);
}

export type ResolveViolationsAnswer = Answer<Outcome, 'NOT_FOUND' | 'PERIOD_ARCHIVED'>;
const resolveInput = z.object({ periodId: docId, resolutions: resolutionsInput });

/**
 * For what is already stored: after the calendar, the Shabbat window, an override or a member's
 * qualifications changed, the editor lists the assignments that no longer fit and the admin decides here.
 */
export const resolveViolations = withMember('admin', {
  input: resolveInput,
  rateLimit: GENERAL_LIMIT,
  handler: resolveAs,
});

async function resolveAs(
  context: MemberContext,
  input: z.infer<typeof resolveInput>,
): Promise<ResolveViolationsAnswer> {
  const editable = await editablePeriod(context, input.periodId);
  if (!editable.ok) return editable;
  const { at } = editable;
  const found = await periodViolations(at);
  const { failed } = await applyResolutions(byRuleChange(context, at, found), input.resolutions);
  await refreshDerived(at.db, at.org, at.periodRef, at.now);
  const answer: ResolveViolationsAnswer = { ok: true, ...outcomeOf(failed) };
  // A retried request gets the same answer and does not log the decisions twice.
  return at.db.runTransaction((transaction) =>
    Promise.resolve(finish(transaction, context, answer)),
  );
}
