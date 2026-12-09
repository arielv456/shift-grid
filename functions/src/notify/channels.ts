// The two channels of an outbox entry: push to every device of each member, and one email per
// member. Each records the pairs it handled in the run's `done`; a failure only sets `hasFailed`.
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  pairKey,
  parseDevice,
  type MemberDoc,
  type MemberPrivate,
  type OutboxEntry,
  type TemplateRule,
} from '@shift-grid/rules';
import type { MailDeps, SendOutcome } from '../email/gmail.ts';
import type { EmailSender } from './email-sender.ts';
import type { EmailText, PushText } from './render.ts';

const MAX_DEVICES = 20;

export type PushMessage = PushText & { installationId: string };
export type PushOutcome = 'sent' | 'unregistered' | 'failed';
export type NotifyDeps = {
  /** One outcome per message, in order. */
  sendPush: (messages: PushMessage[]) => Promise<PushOutcome[]>;
  /** The system account; null while its secrets are not set. */
  sendEmail: ((to: string, email: EmailText) => Promise<void>) | null;
  /** The orgs' own Gmail accounts. */
  mail: MailDeps;
  siteOrigin: string;
};

export type Recipient = { memberId: string; member: MemberDoc; details: MemberPrivate };
export type Run = {
  entry: OutboxEntry;
  rule: TemplateRule;
  done: Set<string>;
  hasFailed: boolean;
  emailsSent: number;
};

/** One device of one recipient. */
type Target = { recipient: Recipient; device: QueryDocumentSnapshot };

export async function sendPushes(
  db: Firestore,
  run: Run,
  due: Recipient[],
  push: PushText,
  deps: NotifyDeps,
): Promise<void> {
  const targets = await targetsOf(db, due);
  const outcomes = await pushTo(targets, push, deps);
  for (const { memberId } of due) markPush(run, memberId, outcomesOf(targets, outcomes, memberId));
  // An installation that is no longer registered is deleted, after `done` already holds the sends.
  const gone = targets.filter((_, index) => (outcomes[index] ?? 'failed') === 'unregistered');
  await Promise.all(gone.map(({ device }) => device.ref.delete()));
}

async function targetsOf(db: Firestore, due: Recipient[]): Promise<Target[]> {
  const devices = await Promise.all(
    due.map((recipient) =>
      db
        .collection(`users/${String(recipient.member.uid)}/devices`)
        .limit(MAX_DEVICES)
        .get(),
    ),
  );
  return due.flatMap((recipient, index) =>
    (devices[index]?.docs ?? []).map((device) => ({ recipient, device })),
  );
}

function pushTo(targets: Target[], push: PushText, deps: NotifyDeps): Promise<PushOutcome[]> {
  if (targets.length === 0) return Promise.resolve([]);
  const messageOf = ({ device }: Target): PushMessage => ({
    ...push,
    installationId: parseDevice(device.data()).installationId,
  });
  return deps.sendPush(targets.map(messageOf));
}

const outcomesOf = (targets: Target[], outcomes: PushOutcome[], memberId: string): PushOutcome[] =>
  targets.flatMap((target, index) =>
    target.recipient.memberId === memberId ? [outcomes[index] ?? 'failed'] : [],
  );

/** One device reached is enough; a member with no device has nothing to send to. */
function markPush(run: Run, memberId: string, outcomes: PushOutcome[]): void {
  const isReached = outcomes.includes('sent') || !outcomes.includes('failed');
  if (isReached) run.done.add(pairKey(memberId, 'push'));
  else run.hasFailed = true;
}

/** `sender` null: no account can send, so the emails are skipped, not retried. */
export async function sendEmails(
  run: Run,
  due: Recipient[],
  email: EmailText,
  sender: Pick<EmailSender, 'send'> | null,
): Promise<void> {
  for (const recipient of due) {
    const key = pairKey(recipient.memberId, 'email');
    const address = recipient.details.email;
    if (address === null || sender === null) run.done.add(key);
    else markEmail(run, key, await sender.send(address, email));
  }
}

function markEmail(run: Run, key: string, outcome: SendOutcome): void {
  if (outcome === 'sent') {
    run.done.add(key);
    run.emailsSent += 1;
    return;
  }
  run.hasFailed = true;
  logger.warn('outbox email failed', { orgId: run.entry.orgId, kind: outcome });
}
