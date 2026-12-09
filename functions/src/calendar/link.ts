// The personal calendar link. A new link replaces the old one, whose lookup is deleted, so the old feed
// stops at once. Only the token's hash is stored, so the link is shown once, when it is made.
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { parseCalendarFeed } from '@shift-grid/rules';
import { z } from 'zod';
import { SITE_ORIGIN } from '../config.ts';
import { withUser, type Answer } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { hashToken, newToken } from '../lib/tokens.ts';

export type CalendarLinkAnswer = Answer<{ url: string }>;

export const feedUrl = (token: string): string => `${SITE_ORIGIN}/cal/${token}.ics`;

/** Stores the new link's hash and deletes the old link's lookup, so the old feed stops at once. */
async function replaceLink(transaction: Transaction, db: Firestore, link: NewLink): Promise<void> {
  const currentRef = db.doc(`users/${link.uid}/calendarFeed/current`);
  const current = await transaction.get(currentRef);
  if (current.exists) {
    const previous = parseCalendarFeed(current.data()).tokenHash;
    transaction.delete(db.doc(`calTokens/${previous}`));
  }
  const { uid, tokenHash, createdAt } = link;
  transaction.create(db.doc(`calTokens/${tokenHash}`), { v: 1, uid, createdAt });
  transaction.set(currentRef, { v: 1, tokenHash, createdAt });
}

type NewLink = { uid: string; tokenHash: string; createdAt: Date };

export const createCalendarLink = withUser({
  input: z.object({}),
  rateLimit: GENERAL_LIMIT,
  handler: async ({ caller, deps }): Promise<CalendarLinkAnswer> => {
    const { db } = deps;
    const token = newToken();
    const link = { uid: caller.uid, tokenHash: hashToken(token), createdAt: new Date(deps.now()) };
    await db.runTransaction((transaction) => replaceLink(transaction, db, link));
    return { ok: true, url: feedUrl(token) };
  },
});
