// Which assignments stop fitting: the period's shifts, as stored or with a proposed change, checked
// against the members' qualifications and restrictions, their own limits and the neighbouring periods.
import type { DocumentReference, Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import {
  engineMember,
  findViolations,
  parseMemberPrivate,
  parseShift,
  parseShiftOverrides,
  type Member,
  type Overridden,
  type Override,
  type Period,
  type PeriodShift,
  type RuleSet,
  type ShiftDoc,
  type ShiftTime,
  type ViolationsResult,
} from '@shift-grid/rules';
import { allRequiredByPost, postedShift, type RequiredByPost } from './posts.ts';
import { MAX_SHIFTS, overridesOf, type PeriodAt } from './store.ts';

type Ref = DocumentReference;

/** A change that is being considered and is not stored yet. */
export type Proposed = {
  rules?: RuleSet;
  shift?: {
    id: string;
    data: Pick<ShiftDoc, 'startsAt' | 'endsAt' | 'date' | 'categoryIds' | 'headcount' | 'postId'>;
  };
};

/** What the period's violations document holds: what no longer fits, and what admins kept anyway. */
export type PeriodFindings = ViolationsResult & {
  /** Assignments kept as one-time exceptions, with the rules they bend. */
  exceptions: {
    shiftId: string;
    assignmentId: string;
    memberId: string;
    overriddenRules: Overridden[];
  }[];
};

const EMPTY: PeriodFindings = { violations: [], overHeadcount: [], exceptions: [] };
const FIRESTORE_GET_ALL = 300;

/** `shifts/{id}/admin/overrides`: the exceptions admins confirmed on the shift, admins-only. */
export const shiftOverridesRef = (shiftRef: Ref): Ref =>
  shiftRef.collection('admin').doc('overrides');

/** The documents that exist, by path, read in chunks Firestore accepts. */
async function getAllIn<T>(
  db: Firestore,
  refs: Ref[],
  read: (data: unknown) => T,
): Promise<Map<string, T>> {
  const found = new Map<string, T>();
  for (let start = 0; start < refs.length; start += FIRESTORE_GET_ALL) {
    const snaps = await db.getAll(...refs.slice(start, start + FIRESTORE_GET_ALL));
    for (const snap of snaps) {
      if (snap.exists) found.set(snap.ref.path, read(snap.data()));
    }
  }
  return found;
}

/** The shifts each member holds in the period before and the period after. */
export async function adjacentByMember(
  db: Firestore,
  orgId: string,
  period: Period,
): Promise<Record<string, ShiftTime[]>> {
  const ids = [period.prevPeriodId, period.nextPeriodId].filter((id) => id !== null);
  const byMember: Record<string, ShiftTime[]> = {};
  for (const periodId of ids) {
    const shifts = db.collection(`orgs/${orgId}/periods/${periodId}/shifts`);
    const snap = await shifts.limit(MAX_SHIFTS).get();
    for (const doc of snap.docs) addHeld(byMember, doc);
  }
  return byMember;
}

function addHeld(byMember: Record<string, ShiftTime[]>, doc: QueryDocumentSnapshot): void {
  const shift = parseShift(doc.data());
  const { startsAt, endsAt, date, categoryIds } = shift;
  for (const memberId of shift.assignedMemberIds) {
    // A member ID is checked with hasOwn: IDs are free text and may name an Object property.
    const held = Object.hasOwn(byMember, memberId) ? (byMember[memberId] ?? []) : [];
    byMember[memberId] = [...held, { id: doc.id, startsAt, endsAt, date, categoryIds }];
  }
}

type Stored = { id: string; ref: Ref; shift: ShiftDoc };
type ShiftOverrides = ReturnType<typeof parseShiftOverrides>;
/** What the check reads besides the period's shifts. */
type Around = {
  required: RequiredByPost;
  overrides: Record<string, Override>;
  members: Record<string, Member>;
  allowed: Map<string, ShiftOverrides>;
  adjacent: Record<string, ShiftTime[]>;
};

/**
 * For a period as it is stored, or as it would be with `proposed` applied. A period nobody is
 * assigned in has nothing to check, and costs one query.
 */
export async function periodViolations(
  at: PeriodAt,
  proposed: Proposed = {},
): Promise<PeriodFindings> {
  const stored = await storedShifts(at.periodRef, proposed);
  const assigned = stored.filter((item) => item.shift.assignments.length > 0);
  if (assigned.length === 0) return EMPTY;
  const around = await readAround(at, assigned);
  const shifts = stored.map((item) => periodShift(item, around));
  const rules = proposed.rules ?? at.period.rules;
  const { members, overrides, adjacent } = around;
  const found = findViolations({ rules, members, overrides, shifts, adjacent, now: at.now });
  return { ...found, exceptions: exceptionsIn(shifts) };
}

async function storedShifts(periodRef: Ref, proposed: Proposed): Promise<Stored[]> {
  const snap = await periodRef.collection('shifts').limit(MAX_SHIFTS).get();
  return snap.docs.map((doc) => {
    const shift = parseShift(doc.data());
    return {
      id: doc.id,
      ref: doc.ref,
      shift: proposed.shift?.id === doc.id ? { ...shift, ...proposed.shift.data } : shift,
    };
  });
}

async function readAround(at: PeriodAt, assigned: Stored[]): Promise<Around> {
  const { db, org, periodRef } = at;
  const orgRef = db.doc(`orgs/${org.orgId}`);
  const memberIds = [...new Set(assigned.flatMap((item) => item.shift.assignedMemberIds))];
  const [required, overrides, members, allowed, adjacent] = await Promise.all([
    allRequiredByPost(orgRef),
    overridesOf(periodRef),
    membersOf(db, orgRef, memberIds),
    confirmedIn(db, assigned),
    adjacentByMember(db, org.orgId, at.period),
  ]);
  return { required, overrides, members, allowed, adjacent };
}

/** The exceptions admins confirmed on the assigned shifts, by the path of their overrides document. */
const confirmedIn = (db: Firestore, assigned: Stored[]): Promise<Map<string, ShiftOverrides>> =>
  getAllIn(
    db,
    assigned.map((item) => shiftOverridesRef(item.ref)),
    parseShiftOverrides,
  );

/** Members without a private document (a full deletion) are checked on counts and times only. */
async function membersOf(db: Firestore, orgRef: Ref, memberIds: string[]) {
  const refs = memberIds.map((memberId) => orgRef.collection('memberPrivate').doc(memberId));
  const secrets = await getAllIn(db, refs, parseMemberPrivate);
  return Object.fromEntries(
    refs.flatMap((ref): [string, Member][] => {
      const secret = secrets.get(ref.path);
      return secret ? [[ref.id, engineMember(ref.id, secret)]] : [];
    }),
  );
}

function periodShift({ id, ref, shift }: Stored, around: Around): PeriodShift {
  const confirmed = around.allowed.get(shiftOverridesRef(ref).path)?.byAssignment;
  const assignments = shift.assignments.map((assignment) => placed(assignment, confirmed));
  return { ...postedShift(id, shift, around.required), assignments };
}

type Confirmed = ShiftOverrides['byAssignment'] | undefined;
type Placed = PeriodShift['assignments'][number];

function placed(assignment: ShiftDoc['assignments'][number], confirmed: Confirmed): Placed {
  // hasOwn: an assignment ID is free text and may name an Object property.
  const entry =
    confirmed && Object.hasOwn(confirmed, assignment.id) ? confirmed[assignment.id] : undefined;
  return {
    id: assignment.id,
    memberId: assignment.memberId,
    at: assignment.at,
    hasException: entry?.exception === true,
    overridden: (entry?.overriddenRules ?? []) as Overridden[],
  };
}

const exceptionsIn = (shifts: PeriodShift[]): PeriodFindings['exceptions'] =>
  shifts.flatMap((shift) =>
    shift.assignments
      .filter((assignment) => assignment.hasException)
      .map((assignment) => ({
        shiftId: shift.id,
        assignmentId: assignment.id,
        memberId: assignment.memberId,
        overriddenRules: assignment.overridden,
      })),
  );
