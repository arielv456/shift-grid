// The invite a token points to, found through its hash without a query, and the answers a link that
// can't be used gives. Shared by the preview and the redeem callables.
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { hashToken, isToken } from '../lib/tokens.ts';

export const tokenInput = z.object({ token: z.string().refine(isToken) });

export type InviteCode = 'INVITE_NOT_FOUND' | 'INVITE_EXPIRED' | 'INVITE_REVOKED' | 'INVITE_FULL';

export const PROBLEM_CODES = {
  expired: 'INVITE_EXPIRED',
  revoked: 'INVITE_REVOKED',
  full: 'INVITE_FULL',
} as const;

export type Found = { orgRef: DocumentReference; inviteRef: DocumentReference };

/** Finds the invite a token points to, without a query. */
export async function findInvite(db: Firestore, token: string): Promise<Found | null> {
  const lookup = await db.doc(`inviteTokens/${hashToken(token)}`).get();
  const data = z.object({ orgId: z.string(), inviteId: z.string() }).safeParse(lookup.data());
  if (!data.success) return null;
  const orgRef = db.doc(`orgs/${data.data.orgId}`);
  return { orgRef, inviteRef: orgRef.collection('invites').doc(data.data.inviteId) };
}
