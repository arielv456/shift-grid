// Sending one outbox entry. The dispatcher claims the entry, checks each recipient again as things are
// now (still an active member with an account, still an admin for admin alerts, their preferences), sends
// what is due and records each member and channel it handled in `done`, so a retry reaches only the rest.
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  isChannelWanted,
  isEmailWithinQuota,
  pairKey,
  parseMember,
  parseMemberPrivate,
  parseOrg,
  parseOutbox,
  quietTimeEnd,
  retryDelay,
  RETRY_DELAYS_MS,
  TEMPLATE_RULES,
  type Org,
  type OutboxEntry,
  type TemplateRule,
} from '@shift-grid/rules';
import { errorKind } from '../lib/error-kind.ts';
import { isTurnNoticeCurrent } from '../rounds/notice.ts';
import { sendEmails, sendPushes, type NotifyDeps, type Recipient, type Run } from './channels.ts';
import { linkFor, loadRenderContext } from './context.ts';
import { openEmailSender, type EmailSender } from './email-sender.ts';
import { renderEmail, renderPush } from './render.ts';

/**
 * How long a claimed entry is left alone, so a second dispatcher run never sends it again. Longer than the
 * dispatcher's own timeout (index.ts), so a run that dies mid-send is retried only after it has stopped.
 */
export const CLAIM_LEASE_MS = 10 * 60 * 1000;

export type { NotifyDeps, PushMessage, PushOutcome } from './channels.ts';

export type DeliverResult = {
  status: 'sent' | 'retry' | 'failed' | 'deferred' | 'notClaimed';
  emailsSent: number;
};

const FAILED: DeliverResult = { status: 'failed', emailsSent: 0 };

/** One dispatcher run sending: its clock, its senders and the day's email count when the batch began. */
type Sending = { db: Firestore; now: number; deps: NotifyDeps; emailsToday: number };

type Claimed = OutboxEntry | 'abandoned' | null;

/**
 * Takes the entry if it is still pending and due; the lease keeps any other run away from it. An entry
 * whose runs kept dying before they could record a result has used up its tries and is closed instead.
 */
function claim(db: Firestore, ref: DocumentReference, now: number): Promise<Claimed> {
  return db.runTransaction((transaction) => claimIn(transaction, ref, now));
}

type Ref = DocumentReference;

async function claimIn(transaction: Transaction, ref: Ref, now: number): Promise<Claimed> {
  const snap = await transaction.get(ref);
  if (!snap.exists) return null;
  const entry = parseOutbox(snap.data());
  if (entry.status !== 'pending' || entry.sendAt > now) return null;
  if (entry.attempts > RETRY_DELAYS_MS.length) {
    transaction.update(ref, { status: 'failed', lastError: 'abandoned' });
    return 'abandoned';
  }
  const lease = { sendAt: new Date(now + CLAIM_LEASE_MS), attempts: entry.attempts + 1 };
  transaction.update(ref, lease);
  return entry;
}

/** Members who may still get this entry: active, with an account, and an admin for admin alerts. */
async function loadRecipients(db: Firestore, run: Run): Promise<Recipients> {
  const { entry, rule } = run;
  const base = `orgs/${entry.orgId}`;
  const refs = entry.recipients.flatMap((memberId) => [
    db.doc(`${base}/members/${memberId}`),
    db.doc(`${base}/memberPrivate/${memberId}`),
  ]);
  const snaps = await db.getAll(...refs);
  const found = entry.recipients.map((memberId, index) =>
    recipientOf(rule, memberId, snaps[index * 2], snaps[index * 2 + 1]),
  );
  return new Map(
    found.flatMap((recipient) => (recipient ? [[recipient.memberId, recipient]] : [])),
  );
}

type Recipients = Map<string, Recipient>;
type Snap = DocumentSnapshot | undefined;

function recipientOf(
  rule: TemplateRule,
  memberId: string,
  memberSnap: Snap,
  privateSnap: Snap,
): Recipient | null {
  if (memberSnap?.exists !== true || privateSnap?.exists !== true) return null;
  const member = parseMember(memberSnap.data());
  if (member.status !== 'active' || member.uid === null) return null;
  if (rule.group === 'admin' && member.role !== 'admin') return null;
  return { memberId, member, details: parseMemberPrivate(privateSnap.data()) };
}

type Channel = OutboxEntry['channels'][number];
type Due = { push: Recipient[]; email: Recipient[] };

/** Sorting an entry's pairs: who gets what now; quiet time ends at `quietEnd` when pushes wait for it. */
type Sorting = {
  run: Run;
  recipients: Recipients;
  quietEnd: number | null;
  quota: number;
  due: Due;
};

/** Splits the recipients by channel, marking as done every pair that won't be sent. */
function sortPairs(run: Run, recipients: Recipients, org: Org, sending: Sending): Sorting {
  const { now, emailsToday: quota } = sending;
  const quiet = run.rule.isDeferrable
    ? quietTimeEnd(now, org.settings.notifyQuiet, org.timezone)
    : null;
  const sorting = { run, recipients, quietEnd: quiet, quota, due: { push: [], email: [] } };
  for (const memberId of run.entry.recipients) {
    for (const channel of run.entry.channels) sortPair(sorting, memberId, channel);
  }
  return sorting;
}

function sortPair(sorting: Sorting, memberId: string, channel: Channel): void {
  const key = pairKey(memberId, channel);
  if (sorting.run.done.has(key)) return;
  const recipient = sorting.recipients.get(memberId);
  const verdict = recipient ? verdictOf(sorting, recipient, channel) : 'skip';
  if (verdict === 'skip') sorting.run.done.add(key);
  else if (verdict !== 'held' && recipient) sorting.due[verdict].push(recipient);
}

/** What happens to one pair: sent on its channel now, held for quiet time, or skipped for good. */
function verdictOf(
  sorting: Sorting,
  recipient: Recipient,
  channel: Channel,
): keyof Due | 'held' | 'skip' {
  const { run } = sorting;
  if (channel !== 'push' && channel !== 'email') return 'skip';
  if (!isChannelWanted(run.rule, recipient.details.notificationPrefs, channel)) return 'skip';
  // Held until quiet time ends: it stays out of `done` for the next run.
  if (channel === 'push') return sorting.quietEnd === null ? 'push' : 'held';
  return isEmailWithinQuota(run.rule, sorting.quota + run.emailsSent) ? 'email' : 'skip';
}

type Update = Record<string, unknown>;

/** The entry's state after this run: sent, retried later, failed for good, or held for quiet time. */
function finish(run: Run, now: number, quietEnd: number | null): Update {
  const { entry } = run;
  const done = [...run.done];
  if (isComplete(run)) {
    return {
      status: 'sent',
      done,
      sentAt: new Date(now),
      attempts: entry.attempts,
      lastError: null,
    };
  }
  if (run.hasFailed) return retryUpdate(done, entry, now);
  // Only quiet-time pushes are left; waiting is not a failed try.
  return { done, attempts: entry.attempts, sendAt: new Date(quietEnd ?? now) };
}

const isComplete = ({ entry, done }: Run): boolean =>
  entry.recipients.every((memberId) =>
    entry.channels.every((channel) => done.has(pairKey(memberId, channel))),
  );

function retryUpdate(done: string[], entry: OutboxEntry, now: number): Update {
  const failures = entry.attempts + 1;
  const delay = retryDelay(failures);
  if (delay === null)
    return { status: 'failed', done, attempts: failures, lastError: 'sendFailed' };
  return { done, attempts: failures, lastError: 'sendFailed', sendAt: new Date(now + delay) };
}

/**
 * Sends the due pairs and returns the end of quiet time when pushes wait for it. Both texts are rendered
 * before anything is sent, so a rendering error never follows a push already on its way.
 */
async function sendTo(sending: Sending, run: Run, org: Org): Promise<number | null> {
  const recipients = await loadRecipients(sending.db, run);
  const sender = await senderFor(sending, run, org);
  // The quota is the sending account's own.
  const quota = sender?.sentToday ?? sending.emailsToday;
  const { due, quietEnd } = sortPairs(run, recipients, org, { ...sending, emailsToday: quota });
  try {
    await sendPairs(sending, run, org, due, sender);
  } finally {
    // From here `emailsSent` is what the system account's batch counts; an org account counted its own.
    if (sender !== null) run.emailsSent = await sender.finish(run.emailsSent);
  }
  return quietEnd;
}

const senderFor = (sending: Sending, run: Run, org: Org): Promise<EmailSender | null> =>
  run.entry.channels.includes('email')
    ? openEmailSender({ ...sending, org, orgId: run.entry.orgId }, sending.emailsToday)
    : Promise.resolve(null);

async function sendPairs(
  sending: Sending,
  run: Run,
  org: Org,
  due: Due,
  sender: EmailSender | null,
): Promise<void> {
  if (due.push.length === 0 && due.email.length === 0) return;
  const { db, deps } = sending;
  const context = await loadRenderContext(db, org, run.entry, linkFor(deps.siteOrigin, run.entry));
  const push = due.push.length > 0 ? renderPush(run.entry, context) : null;
  const email = due.email.length > 0 ? renderEmail(run.entry, context) : null;
  if (push !== null) await sendPushes(db, run, due.push, push, deps);
  if (email !== null) await sendEmails(run, due.email, email, sender);
}

/** Why the entry is closed without sending to anyone, or the org it may go out in. */
async function checkEntry(sending: Sending, ref: DocumentReference, entry: OutboxEntry) {
  // The org in the path decides; an entry whose data names another org reaches nobody.
  if (ref.parent.parent?.id !== entry.orgId) return { lastError: 'orgMismatch' } as const;
  const orgSnap = await sending.db.doc(`orgs/${entry.orgId}`).get();
  const org = orgSnap.exists ? parseOrg(orgSnap.data()) : null;
  // A disabled org's members are told nothing; the entry is closed, not kept for later.
  if (org?.status !== 'active') return { lastError: 'orgDisabled' } as const;
  // The turn it announces was given up, used or ended before its clock started; tell nobody.
  if (!(await isTurnNoticeCurrent(sending.db, org, entry, sending.now))) {
    return { lastError: 'turnOver' } as const;
  }
  return { org };
}

/** Sends what is due; 'closed' when the entry was closed unsent, else the end of quiet time if any. */
async function attempt(sending: Sending, ref: DocumentReference, run: Run): Attempt {
  try {
    const checked = await checkEntry(sending, ref, run.entry);
    if ('org' in checked) return await sendTo(sending, run, checked.org);
    await ref.update({ status: 'failed', ...checked, attempts: run.entry.attempts });
    return 'closed';
  } catch (error) {
    // Anything that breaks takes the normal retry path, keeping the pairs already sent in `done`.
    run.hasFailed = true;
    logger.warn('outbox entry failed', { path: ref.path, kind: errorKind(error) });
    return null;
  }
}

type Attempt = Promise<'closed' | number | null>;

const resultOf = (update: Update): DeliverResult['status'] => {
  if (update.status === 'sent') return 'sent';
  if (update.status === 'failed') return 'failed';
  return update.lastError === 'sendFailed' ? 'retry' : 'deferred';
};

const runOf = (entry: OutboxEntry): Run => ({
  entry,
  rule: TEMPLATE_RULES[entry.template],
  done: new Set(entry.done),
  hasFailed: false,
  emailsSent: 0,
});

async function record(
  ref: DocumentReference,
  run: Run,
  now: number,
  quietEnd: number | null,
): Promise<DeliverResult> {
  const update = finish(run, now, quietEnd);
  await ref.update(update);
  return { status: resultOf(update), emailsSent: run.emailsSent };
}

/**
 * Sends one entry if it is due. `emailsToday` is the day's count when the batch began (quota).
 * Safe to run twice: a second run finds the entry claimed or finished and sends nothing.
 */
export async function deliverOne(
  db: Firestore,
  ref: DocumentReference,
  now: number,
  deps: NotifyDeps,
  emailsToday: number,
): Promise<DeliverResult> {
  const entry = await claim(db, ref, now);
  if (entry === 'abandoned') return FAILED;
  if (entry === null) return { status: 'notClaimed', emailsSent: 0 };
  const run = runOf(entry);
  const quietEnd = await attempt({ db, now, deps, emailsToday }, ref, run);
  return quietEnd === 'closed' ? FAILED : record(ref, run, now, quietEnd);
}
