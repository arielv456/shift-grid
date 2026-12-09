// Storing an invite: the invite document under the org and the lookup document keyed by the token's
// hash. The token itself is returned once to whoever created the invite and is stored nowhere.
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { Role } from '@shift-grid/rules';
import { z } from 'zod';
import { hashToken, newToken } from '../lib/tokens.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Default validity of every kind of invite. */
export const DEFAULT_INVITE_DAYS = 14;
export const MAX_INVITE_DAYS = 90;

/** An email as typed: trimmed and lower-cased, so it compares equal to Google's verified email. */
export const emailInput = z.string().trim().toLowerCase().pipe(z.email().max(254));

export type NewInvite = {
  orgId: string;
  kind: 'org' | 'member' | 'firstAdmin';
  memberId: string | null;
  email: string | null;
  role: Role;
  createdBy: string;
  now: number;
  days: number;
  maxUses: number | null;
};

/** Writes the invite and its lookup; returns the token for the link and the invite's ID. */
export function createInvite(
  transaction: Transaction,
  db: Firestore,
  invite: NewInvite,
): { token: string; inviteId: string } {
  const token = newToken();
  const tokenHash = hashToken(token);
  const ref = db.collection(`orgs/${invite.orgId}/invites`).doc();
  transaction.create(ref, inviteDoc(invite, tokenHash));
  const lookup = { v: 1, orgId: invite.orgId, inviteId: ref.id };
  transaction.create(db.doc(`inviteTokens/${tokenHash}`), lookup);
  return { token, inviteId: ref.id };
}

function inviteDoc(invite: NewInvite, tokenHash: string): Record<string, unknown> {
  const { orgId, kind, memberId, email, role, createdBy, maxUses, now, days } = invite;
  const who = { orgId, kind, memberId, email, role, createdBy };
  const dates = { createdAt: new Date(now), expiresAt: new Date(now + days * DAY_MS) };
  return { v: 1, ...who, tokenHash, ...dates, maxUses, uses: 0, active: true };
}
