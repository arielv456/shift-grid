// What a swap transaction reads about each party: their profile (read before the transaction: names,
// qualifications and phones change rarely and are never locked by a swap) and, inside it, their state in
// this period, their override and their state in the neighbouring periods.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  engineMember,
  parseMember,
  parseMemberPrivate,
  parsePeriod,
  parseShift,
  parseSwap,
  type Member,
  type Org,
  type Period,
  type ShiftDoc,
  type SwapDoc,
  type SwapGiver,
  type SwapMember,
  type SwapSettings,
} from '@shift-grid/rules';
import type { MemberContext } from '../lib/callable.ts';
import { readStates, type StateEntry, type States } from '../periods/assignments.ts';
import { postedShift, type RequiredByPost } from '../periods/posts.ts';
import { adjacentRefs, adjacentShifts } from '../picking/member-shifts.ts';
import { heldIn } from '../picking/placement.ts';

/** Published statuses only: a draft's shifts can't be swapped, and look unknown to members. */
export const SWAPPABLE_STATUSES = ['scheduled', 'active', 'closed'];

export type Profile = { member: Member; displayName: string; phone: string | null };

/** A swap's period, read before the transaction. */
export type SwapAt = { periodRef: DocumentReference; period: Period };

/** What a swap step reads before its transaction: the period and the members' profiles. */
export type SwapSetup = { at: SwapAt; profiles: Map<string, Profile> };

/** A shift read in the transaction. */
export type ShiftRead = { ref: DocumentReference; snap: DocumentSnapshot; shift: ShiftDoc };

export const shiftReadOf = (snap: DocumentSnapshot | undefined): ShiftRead | null =>
  snap?.exists === true ? { ref: snap.ref, snap, shift: parseShift(snap.data()) } : null;

/** Loads a swap for an answer or a decision, outside the transaction (the transaction reads it again). */
export async function loadSwap(
  context: MemberContext,
  swapId: string,
): Promise<{ ref: DocumentReference; swap: SwapDoc } | null> {
  const ref = context.deps.db.doc(`orgs/${context.orgId}/swaps/${swapId}`);
  const snap = await ref.get();
  return snap.exists ? { ref, swap: parseSwap(snap.data()) } : null;
}

/** An active member's name, qualifications, restrictions and phone; null for anyone else. */
async function loadProfile(context: MemberContext, memberId: string): Promise<Profile | null> {
  const orgRef = context.deps.db.doc(`orgs/${context.orgId}`);
  const [memberSnap, privateSnap] = await context.deps.db.getAll(
    orgRef.collection('members').doc(memberId),
    orgRef.collection('memberPrivate').doc(memberId),
  );
  if (memberSnap?.exists !== true) return null;
  const member = parseMember(memberSnap.data());
  if (member.status !== 'active') return null;
  const secret = privateSnap?.exists === true ? parseMemberPrivate(privateSnap.data()) : null;
  const phone = secret?.phone ?? null;
  return { member: engineMember(memberId, secret), displayName: member.displayName, phone };
}

/** Every member's profile; null when any of them is not an active member. */
export async function profilesOf(
  context: MemberContext,
  memberIds: string[],
): Promise<Map<string, Profile> | null> {
  const loaded = await Promise.all(memberIds.map((memberId) => loadProfile(context, memberId)));
  if (loaded.some((profile) => profile === null)) return null;
  return new Map(loaded.flatMap((profile) => (profile ? [[profile.member.id, profile]] : [])));
}

/** A party as read inside the transaction: what the check needs and what the writes need. */
export type Party = SwapMember & { entry: StateEntry };

/**
 * Reads each member's state, override and neighbouring states inside the transaction (before any write).
 * The map holds one party per member ID given.
 */
export async function readParties(
  transaction: Transaction,
  context: MemberContext,
  setup: SwapSetup,
): Promise<Map<string, Party>> {
  const memberIds = [...setup.profiles.keys()];
  const states = await readStates(transaction, setup.at.periodRef, memberIds);
  const neighbours = await Promise.all(
    memberIds.map((memberId) => readNeighbours(transaction, context, setup.at.period, memberId)),
  );
  return partiesOf(setup.profiles, states, neighbours);
}

/** One party per profile with a state; `neighbours` follows the order of `profiles`. */
function partiesOf(
  profiles: Map<string, Profile>,
  states: States,
  neighbours: SwapMember['adjacent'][],
): Map<string, Party> {
  const parties = new Map<string, Party>();
  [...profiles].forEach(([memberId, profile], index) => {
    const entry = states.get(memberId);
    if (entry) parties.set(memberId, partyOf(profile, entry, neighbours[index] ?? []));
  });
  return parties;
}

async function readNeighbours(
  transaction: Transaction,
  context: MemberContext,
  period: Period,
  memberId: string,
): Promise<SwapMember['adjacent']> {
  const refs = adjacentRefs(context.deps.db, context.orgId, period, memberId);
  return refs.length === 0 ? [] : adjacentShifts(await transaction.getAll(...refs));
}

const partyOf = (profile: Profile, entry: StateEntry, adjacent: SwapMember['adjacent']): Party => ({
  member: profile.member,
  override: entry.override,
  held: heldIn(entry),
  adjacent,
  entry,
});

/** The org's swap settings with the period's rules. */
export const swapSettings = (org: Org, period: Period): SwapSettings => ({
  rules: period.rules,
  cutoffHours: org.settings.swapCutoffHours,
  belowMin: org.settings.giveawayBelowMin,
  approval: org.settings.swapApproval,
});

/** A published period the swap belongs to; null for a draft, an archived or a missing one. */
export async function loadSwappablePeriod(
  context: MemberContext,
  periodId: string,
): Promise<SwapAt | null> {
  const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${periodId}`);
  const snap = await periodRef.get();
  if (!snap.exists) return null;
  const period = parsePeriod(snap.data());
  return SWAPPABLE_STATUSES.includes(period.status) ? { periodRef, period } : null;
}

/** The member's assignment on the shift, if they hold it (and it is the one named, when one is). */
export function assignmentOf(
  shift: ShiftDoc,
  memberId: string,
  assignmentId?: string,
): { id: string } | null {
  const found = shift.assignments.find(
    (item) =>
      item.memberId === memberId && (assignmentId === undefined || item.id === assignmentId),
  );
  return found ? { id: found.id } : null;
}

/** A party who hands the shift over, as the swap checks read them. */
export function giverOf(
  party: Party,
  gives: Pick<ShiftRead, 'ref' | 'shift'>,
  required: RequiredByPost,
): SwapGiver {
  const { member, override, held, adjacent } = party;
  return {
    member,
    override,
    held,
    adjacent,
    gives: postedShift(gives.ref.id, gives.shift, required),
  };
}

/** One side of a swap: the member, the shift and the assignment they hand over. */
export type Side = SwapDoc['from'];

/** True while the side's member still holds the named assignment on the shift. */
export const holdsSide = (shift: ShiftDoc | null | undefined, side: Side): boolean =>
  shift ? assignmentOf(shift, side.memberId, side.assignmentId) !== null : false;

/** Everyone on the swap: the one who offered it and the other side or the taker, once each. */
export const swapMemberIds = (swap: SwapDoc): string[] => [
  ...new Set(
    [swap.from.memberId, swap.to?.memberId, swap.takenBy].filter(
      (id): id is string => typeof id === 'string',
    ),
  ),
];

/** The fields that name a swap's members. */
export const PARTY_FIELDS = ['from.memberId', 'to.memberId', 'takenBy'] as const;

/** The sides whose assignment changes hands: an exchange has two, a giveaway one. */
export const swapSides = (swap: SwapDoc): Side[] =>
  swap.type === 'exchange' && swap.to ? [swap.from, swap.to] : [swap.from];

/** The phones on a swap's contacts, by side: null for a side not known yet, or with no phone. */
export const contactsOf = (
  profiles: Map<string, Profile>,
  from: string,
  to: string | null,
): Record<string, unknown> => ({
  v: 1,
  from: profiles.get(from)?.phone ?? null,
  to: to === null ? null : (profiles.get(to)?.phone ?? null),
});
