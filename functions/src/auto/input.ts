// What auto-assign reads: the period's shifts with each post's qualifications, the org's active members
// (no-login members included) with their qualifications, restrictions, override, what they hold now and
// in the neighbouring periods, and their marks. Read outside any transaction: a draft is checked
// again, member by member, when it is published.
import type { DocumentReference, Firestore, QuerySnapshot } from 'firebase-admin/firestore';
import {
  engineMember,
  heldOf,
  overrideOf,
  parseMember,
  parseMemberPrivate,
  parseMemberState,
  parseOverride,
  parsePreferences,
  parseShift,
  type AutoInput,
  type AutoMember,
  type Period,
  type Preference,
  type Shift,
} from '@shift-grid/rules';
import { allRequiredByPost, postedShift } from '../periods/posts.ts';
import { MAX_MEMBERS, MAX_SHIFTS } from '../periods/store.ts';
import { adjacentByMember } from '../periods/findings.ts';

export async function loadAutoInput(source: AutoSource, options: AutoOptions): Promise<AutoInput> {
  const [org, side, adjacent] = await readAll(source);
  return {
    rules: source.period.rules,
    scope: options.scope,
    shifts: shiftsOf(org, side),
    members: autoMembers(org, side, adjacent),
    preferences: marksOf(side),
    now: options.now,
  };
}

function readAll({ db, orgId, periodRef, period }: AutoSource) {
  return Promise.all([
    readOrgSide(db.doc(`orgs/${orgId}`)),
    readPeriodSide(periodRef),
    adjacentByMember(db, orgId, period),
  ]);
}

/** The period auto-assign runs on. */
export type AutoSource = {
  db: Firestore;
  orgId: string;
  periodRef: DocumentReference;
  period: Period;
};

type AutoOptions = { scope: AutoInput['scope']; now: number };

/** What each post requires, the org's active members and their private documents. */
async function readOrgSide(orgRef: DocumentReference) {
  const [required, memberSnap, privateSnap] = await Promise.all([
    allRequiredByPost(orgRef),
    orgRef.collection('members').where('status', '==', 'active').limit(MAX_MEMBERS).get(),
    orgRef.collection('memberPrivate').limit(MAX_MEMBERS).get(),
  ]);
  return { required, memberSnap, privateSnap };
}

/** The period's shifts, overrides, member states and marks. */
async function readPeriodSide(periodRef: DocumentReference) {
  const [shiftSnap, overrideSnap, stateSnap, markSnap] = await Promise.all([
    periodRef.collection('shifts').limit(MAX_SHIFTS).get(),
    periodRef.collection('overrides').limit(MAX_MEMBERS).get(),
    periodRef.collection('memberStates').limit(MAX_MEMBERS).get(),
    periodRef.collection('preferences').limit(MAX_MEMBERS).get(),
  ]);
  return { shiftSnap, overrideSnap, stateSnap, markSnap };
}

type OrgSide = Awaited<ReturnType<typeof readOrgSide>>;
type PeriodSide = Awaited<ReturnType<typeof readPeriodSide>>;
type Adjacent = Awaited<ReturnType<typeof adjacentByMember>>;

function autoMembers(org: OrgSide, side: PeriodSide, adjacent: Adjacent): AutoMember[] {
  const secrets = byId(org.privateSnap, parseMemberPrivate);
  const overrides = byId(side.overrideSnap, (data) => overrideOf(parseOverride(data)));
  const states = byId(side.stateSnap, parseMemberState);
  return org.memberSnap.docs
    .filter((doc) => !parseMember(doc.data()).archived)
    .map((doc) => ({
      ...engineMember(doc.id, secrets.get(doc.id)),
      override: overrides.get(doc.id) ?? null,
      held: heldOf(states.get(doc.id)?.items ?? []),
      adjacent: Object.hasOwn(adjacent, doc.id) ? (adjacent[doc.id] ?? []) : [],
    }));
}

const shiftsOf = (org: OrgSide, side: PeriodSide): Shift[] =>
  side.shiftSnap.docs.map((doc) => postedShift(doc.id, parseShift(doc.data()), org.required));

const byId = <T>(snap: QuerySnapshot, parse: (data: unknown) => T): Map<string, T> =>
  new Map(snap.docs.map((doc) => [doc.id, parse(doc.data())]));

const marksOf = ({ markSnap }: PeriodSide): Record<string, Record<string, Preference>> =>
  Object.fromEntries(markSnap.docs.map((doc) => [doc.id, parsePreferences(doc.data()).byShift]));
