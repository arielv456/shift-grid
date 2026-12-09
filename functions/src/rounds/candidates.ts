// What the turn logic needs to know about the members it walks past: the period's free shifts,
// read once per walk, and each member's profile, state and neighbouring states, read once per member.
// Plain reads, not locked: who gets the next turn is settled by the short transaction that writes it.
import {
  engineMember,
  parseMember,
  parseMemberPrivate,
  parseShift,
  type Shift,
  type TurnCandidate,
} from '@shift-grid/rules';
import { readStates } from '../periods/assignments.ts';
import { adjacentRefs, adjacentShifts } from '../picking/member-shifts.ts';
import { postedShift, requiredByPost } from '../periods/posts.ts';
import { heldIn } from '../picking/placement.ts';
import type { TurnsTarget } from './turns.ts';

/** The period's shifts that have not started and have a free place, as the rules engine reads them. */
export async function freeShifts(target: TurnsTarget, now: number): Promise<Shift[]> {
  const snaps = await target.periodRef
    .collection('shifts')
    .where('startsAt', '>', new Date(now))
    .get();
  const open = snaps.docs
    .map((doc) => ({ id: doc.id, shift: parseShift(doc.data()) }))
    .filter(({ shift }) => shift.assignedMemberIds.length < shift.headcount);
  const postIds = open.map(({ shift }) => shift.postId);
  const required = await requiredByPost(target.db, target.org.orgId, postIds);
  return open.map(({ id, shift }) => postedShift(id, shift, required));
}

/** One member as a turn candidate; a member who is gone is inactive. */
export async function loadCandidate(target: TurnsTarget, memberId: string): Promise<TurnCandidate> {
  const { member, secret, adjacent } = await readCandidate(target, memberId);
  const entry = (await readStates(target.db, target.periodRef, [memberId])).get(memberId);
  const check = {
    rules: target.period.rules,
    override: entry?.override ?? null,
    member: engineMember(memberId, secret),
    held: entry ? heldIn(entry) : [],
    adjacent,
    otherOrgs: [],
  };
  const hasLogin = member?.uid !== null && member?.uid !== undefined;
  return { isActive: member?.status === 'active', hasLogin, check };
}

/** The member, their private document and their shifts in the neighbouring periods. */
async function readCandidate(target: TurnsTarget, memberId: string) {
  const { db, org, period } = target;
  const orgRef = db.doc(`orgs/${org.orgId}`);
  const [memberSnap, privateSnap, ...adjacent] = await db.getAll(
    orgRef.collection('members').doc(memberId),
    orgRef.collection('memberPrivate').doc(memberId),
    ...adjacentRefs(db, org.orgId, period, memberId),
  );
  return {
    member: memberSnap?.exists === true ? parseMember(memberSnap.data()) : null,
    secret: privateSnap?.exists === true ? parseMemberPrivate(privateSnap.data()) : null,
    adjacent: adjacentShifts(adjacent),
  };
}
