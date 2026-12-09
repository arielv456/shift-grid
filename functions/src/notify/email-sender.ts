// Which account sends an entry's emails. The org's own Gmail account while its status is `ok`,
// else the system account, else none. Each account has its own daily quota: the system's is
// counted per batch (send-due.ts), an org account's per entry, here.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  EMAIL_DAILY_QUOTA,
  parseMailDay,
  parseMailSecret,
  parseMailSender,
  type MailSecret,
  type Org,
} from '@shift-grid/rules';
import type { GmailSession, SendOutcome } from '../email/gmail.ts';
import { isMailKey, open } from '../email/secret-box.ts';
import { errorKind } from '../lib/error-kind.ts';
import { addOutbox } from '../lib/outbox.ts';
import { adminMemberIds } from '../periods/core.ts';
import type { NotifyDeps } from './channels.ts';
import type { EmailText } from './render.ts';

export type EmailSender = {
  /** The account's emails today when the entry began (quota). */
  sentToday: number;
  send: (to: string, email: EmailText) => Promise<SendOutcome>;
  /** Closes the account; returns how many of `sent` count toward the system account's batch total. */
  finish: (sent: number) => Promise<number>;
};

type Opening = { db: Firestore; now: number; deps: NotifyDeps; org: Org; orgId: string };

const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);
const senderPath = (orgId: string): string => `orgs/${orgId}/mailSender/current`;

/** `systemSentToday`: the system account's count when the batch began. */
export async function openEmailSender(
  opening: Opening,
  systemSentToday: number,
): Promise<EmailSender | null> {
  const own = await openOrgAccount(opening);
  if (own !== null) return own;
  const { sendEmail } = opening.deps;
  if (sendEmail === null) return null;
  return {
    sentToday: systemSentToday,
    send: outcomeOf(sendEmail),
    finish: (sent) => Promise.resolve(sent),
  };
}

const outcomeOf =
  (send: NonNullable<NotifyDeps['sendEmail']>) =>
  async (to: string, email: EmailText): Promise<SendOutcome> => {
    try {
      await send(to, email);
      return 'sent';
    } catch (error) {
      // The pair stays unsent and the entry takes the normal retry path.
      logger.warn('system email failed', { kind: errorKind(error) });
      return 'failed';
    }
  };

async function openOrgAccount(opening: Opening): Promise<EmailSender | null> {
  const stored = await readOrgAccount(opening);
  if (stored === null) return null;
  const session = await sessionOf(opening, stored.secret);
  if (session === null) return null;
  return orgSender(opening, {
    address: stored.secret.address,
    session,
    sentToday: stored.sentToday,
  });
}

/** The org's account while its status is `ok`, with what it sent today; null when there is none. */
async function readOrgAccount({ db, now, orgId }: Opening) {
  const base = `orgs/${orgId}/mailSecret`;
  const [senderSnap, secretSnap, daySnap] = await db.getAll(
    db.doc(senderPath(orgId)),
    db.doc(`${base}/current`),
    db.doc(`${base}/day-${dayOf(now)}`),
  );
  if (senderSnap?.exists !== true || secretSnap?.exists !== true) return null;
  if (parseMailSender(senderSnap.data()).status !== 'ok') return null;
  const sentToday = daySnap?.exists === true ? parseMailDay(daySnap.data()).sent : 0;
  return { secret: parseMailSecret(secretSnap.data()), sentToday };
}

type Account = { address: string; session: GmailSession; sentToday: number };

async function sessionOf(opening: Opening, secret: MailSecret): Promise<GmailSession | null> {
  const { deps, orgId } = opening;
  const key = deps.mail.key();
  if (!isMailKey(key)) {
    // Unbound function or bad secret version: the system sender takes over and no org is blamed.
    logger.error('MAIL_ENCRYPTION_KEY missing or malformed', { orgId });
    return null;
  }
  const pass = await passwordOf(opening, secret, key);
  return pass === null ? null : deps.mail.openGmail({ user: secret.address, pass });
}

async function passwordOf(
  opening: Opening,
  secret: MailSecret,
  key: string,
): Promise<string | null> {
  try {
    return open(secret, opening.orgId, key);
  } catch (error) {
    // The stored box no longer opens (the key was replaced): the admins connect the account again.
    logger.warn('org mail secret does not open', { orgId: opening.orgId, kind: errorKind(error) });
    await markMailFailed(opening);
    return null;
  }
}

function orgSender(opening: Opening, account: Account): EmailSender {
  return {
    sentToday: account.sentToday,
    send: refusalAware(opening, account),
    finish: async (sent) => {
      account.session.close();
      if (sent > 0) await countOrgEmails(opening, account.sentToday, sent);
      return 0;
    },
  };
}

/** After a refused login, no second try in this entry: repeated bad logins can lock the account. */
function refusalAware(opening: Opening, account: Account): EmailSender['send'] {
  let isRefused = false;
  const from = { name: opening.org.name, address: account.address };
  return async (to, email) => {
    if (isRefused) return 'failed';
    const outcome = await account.session.send({ from, to, ...email });
    if (outcome !== 'auth') return outcome;
    isRefused = true;
    await markMailFailed(opening);
    return outcome;
  };
}

async function countOrgEmails(opening: Opening, before: number, sent: number): Promise<void> {
  const { db, now, orgId } = opening;
  const ref = db.doc(`orgs/${orgId}/mailSecret/day-${dayOf(now)}`);
  await ref.set({ v: 1, orgId, sent: FieldValue.increment(sent) }, { merge: true });
  if (before < EMAIL_DAILY_QUOTA && before + sent >= EMAIL_DAILY_QUOTA) {
    // The same line the log-based alert matches, with the org's account named.
    logger.warn('daily email quota reached', { sent: before + sent, orgId });
  }
}

/** `ok` → `failed` and the admins' notice in one write, so the notice goes out once. */
export async function markMailFailed({ db, now, orgId }: Opening): Promise<void> {
  const admins = await adminMemberIds(db, orgId);
  const ref = db.doc(senderPath(orgId));
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists || parseMailSender(snap.data()).status !== 'ok') return;
    transaction.update(ref, { status: 'failed', failedAt: new Date(now) });
    addOutbox(transaction, db, orgId, now, { template: 'admin.mailFailed', recipients: admins });
  });
}
