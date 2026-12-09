// Org settings: name, time zone, terms, the settings block and the default rules for new periods.
// Each call replaces whole sections, so a section is always saved as the admin saw it.
import { FieldPath, type Firestore, type Transaction } from 'firebase-admin/firestore';
import {
  changedRuleValues,
  orgSettings,
  orgTerms,
  name,
  parseAccess,
  parseOrg,
  ruleSet,
  type Org,
  type RuleValues,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import {
  finish,
  withMember,
  type Answer,
  type Failure,
  type MemberContext,
} from '../lib/callable.ts';
import { eachPage } from '../lib/paging.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { recomputeCategories } from '../periods/calendar.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';
import { namesUnknownCategory } from '../periods/store.ts';

const timezone = z.string().refine((value) => Intl.supportedValuesOf('timeZone').includes(value));

type UpdateCode =
  'TIMEZONE_LOCKED' | 'TIMEZONE_DRAFTS' | 'UNKNOWN_ID' | 'NOTHING_TO_SAVE' | 'CUTOFF_REQUIRED';
export type UpdateOrgAnswer = Answer<object, UpdateCode>;

type Flat = Record<string, string | number | boolean | null>;
type Change = { before: Flat; after: Flat };

/** A settings block as dotted keys and plain values, the shape the audit log keeps. */
export function flatten(value: unknown, prefix = ''): Flat {
  if (value === null || typeof value !== 'object') {
    return { [prefix]: value as string | number | boolean | null };
  }
  return Object.entries(value).reduce<Flat>(
    (all, [key, inner]) => ({
      ...all,
      ...flatten(inner, prefix === '' ? key : `${prefix}.${key}`),
    }),
    {},
  );
}

/** The keys whose value differs, with the value on each side (a key missing on one side is null). */
export function changedValues(before: Flat, after: Flat): Change {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => before[key] !== after[key],
  );
  return {
    before: Object.fromEntries(keys.map((key) => [key, before[key] ?? null])),
    after: Object.fromEntries(keys.map((key) => [key, after[key] ?? null])),
  };
}

const updateInput = z.object({
  name: name.optional(),
  timezone: timezone.optional(),
  terms: orgTerms.optional(),
  settings: orgSettings.optional(),
  defaultRules: ruleSet.optional(),
});
type UpdateInput = z.infer<typeof updateInput>;
/** One save: the sections sent and what the audit log records of them. */
type Saving = { input: UpdateInput; sections: string[]; change: Logged };
/** The settings' and the rules' values on each side, as the audit log keeps them. */
type LoggedValues = Record<string, Flat[string] | RuleValues[string]>;
type Logged = { before: LoggedValues; after: LoggedValues };

export const updateOrg = withMember('admin', {
  input: updateInput,
  rateLimit: GENERAL_LIMIT,
  handler: (context, input) => updateOrgIn(context, input),
});

async function updateOrgIn(context: MemberContext, input: UpdateInput): Promise<UpdateOrgAnswer> {
  const sections = Object.keys(input).filter(
    (key) => input[key as keyof UpdateInput] !== undefined,
  );
  const refusal = await refusalOf(context, input, sections);
  if (refusal) return refusal;
  const saving = { input, sections, change: changeOf(context.org, input) };
  const { db } = context.deps;
  const answer = await db.runTransaction((transaction) => saveIn(transaction, context, saving));
  if (answer.ok) await afterSave(context, input);
  return answer;
}

async function refusalOf(
  context: MemberContext,
  input: UpdateInput,
  sections: string[],
): Promise<Failure<UpdateCode> | null> {
  const { org } = context;
  if (sections.length === 0) return { ok: false, code: 'NOTHING_TO_SAVE' };
  // The time zone is fixed once a period has left `draft`.
  const isNewZone = input.timezone !== undefined && input.timezone !== org.timezone;
  if (isNewZone && org.timezoneLocked) return { ok: false, code: 'TIMEZONE_LOCKED' };
  // A draft's shift times were made in the old zone and would show the wrong hours.
  if (isNewZone && (await hasDraft(context))) return { ok: false, code: 'TIMEZONE_DRAFTS' };
  if (clearsCutoff(org, input)) return { ok: false, code: 'CUTOFF_REQUIRED' };
  return null;
}

async function hasDraft({ deps, orgId }: MemberContext): Promise<boolean> {
  const periods = deps.db.collection(`orgs/${orgId}/periods`);
  const drafts = await periods.where('status', '==', 'draft').limit(1).get();
  return !drafts.empty;
}

/** The self-cancel cutoff is required; once set it can change but not be cleared. */
const clearsCutoff = (org: Org, input: UpdateInput): boolean =>
  input.settings?.selfCancelCutoffHours === null && org.settings.selfCancelCutoffHours !== null;

/**
 * Before and after as values. The name and the terms are free text and stay out of the log; a rule
 * set is logged by rule ID, without its labels.
 */
function changeOf(org: Org, input: UpdateInput): Logged {
  const rules = input.defaultRules
    ? changedRuleValues(org.defaultRules, input.defaultRules)
    : { before: {}, after: {} };
  const withSettings = (settings: unknown) => (input.settings ? { settings } : {});
  const change = changedValues(
    flatten({ timezone: org.timezone, ...withSettings(org.settings) }),
    flatten({ timezone: input.timezone ?? org.timezone, ...withSettings(input.settings) }),
  );
  return {
    before: { ...change.before, ...rules.before },
    after: { ...change.after, ...rules.after },
  };
}

async function saveIn(
  transaction: Transaction,
  context: MemberContext,
  { input, sections, change }: Saving,
): Promise<UpdateOrgAnswer> {
  const orgRef = context.deps.db.doc(`orgs/${context.orgId}`);
  const rules = input.defaultRules;
  const isUnknown = rules !== undefined && (await namesUnknownCategory(orgRef, rules, transaction));
  if (isUnknown) return { ok: false, code: 'UNKNOWN_ID' };
  transaction.update(orgRef, input);
  const isRulesOnly = rules !== undefined && sections.length === 1;
  const action = isRulesOnly ? 'org.updateRules' : 'org.updateSettings';
  auditAs(actingIn(transaction, context), { action, params: { sections }, ...change });
  return finish(transaction, context, { ok: true });
}

async function afterSave({ deps, orgId, org }: MemberContext, input: UpdateInput): Promise<void> {
  const { db } = deps;
  if (input.name !== undefined && input.name !== org.name) {
    await refreshOrgName(db, orgId, input.name);
  }
  if (input.settings === undefined && input.timezone === undefined) return;
  // The Shabbat and holiday windows decide the categories of existing shifts.
  const saved = parseOrg((await db.doc(`orgs/${orgId}`).get()).data());
  await recomputeCategories(db, saved, deps.now());
  // The settings feed the feasibility check (the self-cancel cutoff).
  await refreshOpenPeriods(db, saved, deps.now());
}

/** Firestore's limit for one batch is 500 writes. */
const NAME_BATCH = 400;

/**
 * `orgName` in each user's own list of orgs is a copy. After a rename the copies are refreshed
 * here, outside the transaction: safe to repeat, and a missed copy only shows the old name in the switcher.
 * Someone who left keeps the name the org had when they left: they get nothing new from it.
 */
async function refreshOrgName(db: Firestore, orgId: string, orgName: string): Promise<void> {
  const ordered = db.collection(`orgs/${orgId}/access`).orderBy(FieldPath.documentId());
  await eachPage(ordered, NAME_BATCH, async (docs) => {
    const batch = db.batch();
    for (const doc of docs) {
      if (parseAccess(doc.data()).status === 'left') continue;
      batch.update(db.doc(`users/${doc.id}/memberships/${orgId}`), { orgName });
    }
    await batch.commit();
  });
}
