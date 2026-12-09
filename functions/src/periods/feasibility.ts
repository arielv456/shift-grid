// Feasibility for one period as it is stored, and keeping the period's derived fields up to date: the feasibility
// result and the number of places.
import type { DocumentReference } from 'firebase-admin/firestore';
import {
  canPublish,
  engineMember,
  feasibility,
  parseMember,
  parseMemberPrivate,
  parsePeriod,
  parseShift,
  type FeasibilityIssue,
  type Member,
  type ShiftDoc,
} from '@shift-grid/rules';
import { allRequiredByPost, type RequiredByPost } from './posts.ts';
import { MAX_MEMBERS, MAX_SHIFTS, overridesOf, type PeriodAt, type PeriodRefAt } from './store.ts';

type Ref = DocumentReference;

export type FeasibilityResult = {
  ok: boolean;
  issues: FeasibilityIssue[];
  places: number;
  taken: number;
  /** Everyone who holds an assignment in the period. */
  assignedMemberIds: string[];
};

/**
 * For one period as it is stored now. `isPublishing` judges it as a draft about to be published.
 * Reads the period's shifts and overrides, the posts and the org's active members.
 */
export async function checkFeasibility(
  at: PeriodAt,
  isPublishing: boolean,
): Promise<FeasibilityResult> {
  const { shifts, required, members, overrides } = await readInputs(at);
  const demand = shifts.map((shift) => demandOf(shift, required));
  const issues = feasibility({
    ...settingsOf(at),
    members,
    overrides,
    shifts: demand,
    isPublishing,
  });
  return resultOf(issues, shifts);
}

async function readInputs({ db, org, periodRef }: PeriodAt) {
  const orgRef = db.doc(`orgs/${org.orgId}`);
  const [shifts, required, members, overrides] = await Promise.all([
    shiftsOf(periodRef),
    allRequiredByPost(orgRef),
    activeMembers(orgRef),
    overridesOf(periodRef),
  ]);
  return { shifts, required, members, overrides };
}

async function shiftsOf(periodRef: Ref): Promise<ShiftDoc[]> {
  const snap = await periodRef.collection('shifts').limit(MAX_SHIFTS).get();
  return snap.docs.map((doc) => parseShift(doc.data()));
}

/** The org's active members, with what the check needs from their private documents. */
async function activeMembers(orgRef: Ref): Promise<Member[]> {
  const [memberSnap, privateSnap] = await Promise.all([
    orgRef.collection('members').where('status', '==', 'active').limit(MAX_MEMBERS).get(),
    orgRef.collection('memberPrivate').limit(MAX_MEMBERS).get(),
  ]);
  const secrets = new Map(privateSnap.docs.map((doc) => [doc.id, parseMemberPrivate(doc.data())]));
  return memberSnap.docs.map((doc) => {
    // Read through its parser like every stored document: a malformed member fails the check.
    parseMember(doc.data());
    return engineMember(doc.id, secrets.get(doc.id));
  });
}

const demandOf = (shift: ShiftDoc, required: RequiredByPost) => ({
  postId: shift.postId,
  headcount: shift.headcount,
  categoryIds: shift.categoryIds,
  requiredQualificationIds: required.get(shift.postId) ?? [],
});

const settingsOf = ({ org, period, now }: PeriodAt) => ({
  rules: period.rules,
  stages: period.stages,
  selfCancelCutoffHours: org.settings.selfCancelCutoffHours,
  now,
});

const resultOf = (issues: FeasibilityIssue[], shifts: ShiftDoc[]): FeasibilityResult => ({
  ok: canPublish(issues),
  issues,
  places: shifts.reduce((sum, shift) => sum + shift.headcount, 0),
  taken: shifts.reduce((sum, shift) => sum + shift.assignments.length, 0),
  assignedMemberIds: [...new Set(shifts.flatMap((shift) => shift.assignedMemberIds))],
});

/**
 * Recomputes the derived feasibility document and the two derived fields on the period. Runs after
 * a change, outside its transaction: safe to repeat, and it never touches `configVersion`.
 */
export async function refreshFeasibility(at: PeriodRefAt): Promise<FeasibilityResult | null> {
  const snap = await at.periodRef.get();
  if (!snap.exists) return null;
  const period = parsePeriod(snap.data());
  const result = await checkFeasibility({ ...at, period }, period.status === 'draft');
  const batch = at.db.batch();
  batch.set(at.periodRef.collection('admin').doc('feasibility'), feasibilityDoc(at, result));
  const { ok, places, taken } = result;
  const isChanged =
    period.feasibilityOk !== ok || period.places !== places || period.taken !== taken;
  if (isChanged) batch.update(at.periodRef, { feasibilityOk: ok, places, taken });
  await batch.commit();
  return result;
}

const feasibilityDoc = ({ org, now }: PeriodRefAt, result: FeasibilityResult) => ({
  v: 1,
  orgId: org.orgId,
  checkedAt: new Date(now),
  ok: result.ok,
  issues: result.issues.map(({ level, code, ruleId, params }) => ({
    code,
    severity: level,
    ...(ruleId === undefined ? {} : { ruleId }),
    params,
  })),
});
