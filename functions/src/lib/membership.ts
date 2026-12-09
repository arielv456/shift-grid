// A person's place in an org lives in three documents that must always agree:
// `members/{memberId}` (shown to the org), `access/{uid}` (the only thing Security Rules and the wrappers
// read) and `users/{uid}/memberships/{orgId}` (the user's own list of orgs). They are written together here.
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { MemberStatusName, Role } from '@shift-grid/rules';

export type Link = {
  orgId: string;
  orgName: string;
  uid: string;
  memberId: string;
  role: Role;
  status: MemberStatusName;
};

/** Writes `access` and `memberships` for a member who has a user account. */
export function setLink(transaction: Transaction, db: Firestore, link: Link): void {
  const { orgId, orgName, uid, memberId, role, status } = link;
  transaction.set(db.doc(`orgs/${orgId}/access/${uid}`), { v: 1, orgId, memberId, role, status });
  transaction.set(db.doc(`users/${uid}/memberships/${orgId}`), {
    v: 1,
    memberId,
    role,
    status,
    orgName,
  });
}

/** Removes both, for a declined join request (declining deletes the pending record). */
export function deleteLink(
  transaction: Transaction,
  db: Firestore,
  orgId: string,
  uid: string,
): void {
  transaction.delete(db.doc(`orgs/${orgId}/access/${uid}`));
  transaction.delete(db.doc(`users/${uid}/memberships/${orgId}`));
}

export type NewMember = {
  orgId: string;
  uid: string | null;
  displayName: string;
  role: Role;
  status: MemberStatusName;
  email: string | null;
  now: number;
};

/** Creates `members/{memberId}` and its private document. */
export function createMember(
  transaction: Transaction,
  db: Firestore,
  memberId: string,
  member: NewMember,
): void {
  const { orgId } = member;
  transaction.create(db.doc(`orgs/${orgId}/members/${memberId}`), memberDoc(member));
  transaction.create(db.doc(`orgs/${orgId}/memberPrivate/${memberId}`), privateDoc(member));
}

const privateDoc = ({ orgId, email }: NewMember): Record<string, unknown> => ({
  v: 1,
  orgId,
  email,
  phone: null,
  qualificationIds: [],
  restrictionCategoryIds: [],
  notificationPrefs: {},
});

const memberDoc = (member: NewMember): Record<string, unknown> => ({
  v: 1,
  orgId: member.orgId,
  uid: member.uid,
  displayName: member.displayName,
  role: member.role,
  status: member.status,
  joinedAt: new Date(member.now),
  leftAt: null,
  archived: false,
});
