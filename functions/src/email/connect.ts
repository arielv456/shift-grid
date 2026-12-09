// An admin connects the org's own Gmail account (or replaces it), or disconnects it. The login
// and a test email to the admin's own verified address come first, outside any transaction; only an
// account that passed both is stored, its App Password sealed (secret-box.ts) where no client reads it.
// Neither the address nor the password reaches the audit log, the answer or a log line.
import type { Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import { SITE_ORIGIN } from '../config.ts';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT, MAIL_CONNECT_LIMIT } from '../lib/rate-limit.ts';
import type { SendOutcome } from './gmail.ts';
import { seal } from './secret-box.ts';
import { buildTestEmail } from './test-email.ts';

/** Google shows an App Password as four groups of four letters; spaces and case don't matter. */
const appPassword = z
  .string()
  .max(64)
  .transform((value) => value.replace(/\s+/g, '').toLowerCase())
  .pipe(z.string().regex(/^[a-z]{16}$/));

const connectInput = z.object({ address: z.email().max(254), appPassword });
type ConnectInput = z.infer<typeof connectInput>;

export type ConnectCode = 'NO_VERIFIED_EMAIL' | 'MAIL_LOGIN_FAILED' | 'MAIL_SEND_FAILED';

const CODE_OF: Record<Exclude<SendOutcome, 'sent'>, ConnectCode> = {
  auth: 'MAIL_LOGIN_FAILED',
  failed: 'MAIL_SEND_FAILED',
};

export const connectOrgMail = withMember('admin', {
  input: connectInput,
  rateLimit: MAIL_CONNECT_LIMIT,
  handler: (context, input) => connect(context, input),
});

async function connect(
  context: MemberContext,
  input: ConnectInput,
): Promise<Answer<object, ConnectCode>> {
  const to = context.caller.verifiedEmail;
  if (to === null) return { ok: false, code: 'NO_VERIFIED_EMAIL' };
  const outcome = await sendCheck(context, input, to);
  if (outcome !== 'sent') return { ok: false, code: CODE_OF[outcome] };
  const { db } = context.deps;
  return db.runTransaction((transaction) => storeIn(transaction, context, input));
}

/** Logs in as the account and sends the test email from it to the admin, as an org email will go. */
async function sendCheck(
  context: MemberContext,
  input: ConnectInput,
  to: string,
): Promise<SendOutcome> {
  const session = context.deps.mail.openGmail({ user: input.address, pass: input.appPassword });
  const from = { name: context.org.name, address: input.address };
  try {
    return await session.send(buildTestEmail(from, to, SITE_ORIGIN));
  } finally {
    session.close();
  }
}

// eslint-disable-next-line @typescript-eslint/require-await -- runTransaction takes a promise-returning function
async function storeIn(transaction: Transaction, context: MemberContext, input: ConnectInput) {
  const { deps, orgId } = context;
  const acting = actingIn(transaction, context);
  const stored = { v: 1, orgId, address: input.address };
  const box = seal(input.appPassword, orgId, deps.mail.key());
  const status = { status: 'ok', connectedAt: new Date(acting.now), failedAt: null };
  transaction.set(deps.db.doc(`orgs/${orgId}/mailSecret/current`), { ...stored, ...box });
  transaction.set(deps.db.doc(`orgs/${orgId}/mailSender/current`), { ...stored, ...status });
  auditAs(acting, { action: 'org.connectMail' });
  return finish(transaction, context, { ok: true as const });
}

export const disconnectOrgMail = withMember('admin', {
  input: z.object({ confirm: z.literal(true) }),
  rateLimit: GENERAL_LIMIT,
  handler: (context) =>
    context.deps.db.runTransaction((transaction) => disconnectIn(transaction, context)),
});

/** Async only to fit `runTransaction`: every read and write here is the transaction's. */
// eslint-disable-next-line @typescript-eslint/require-await -- runTransaction takes a promise-returning function
async function disconnectIn(transaction: Transaction, context: MemberContext) {
  const base = `orgs/${context.orgId}`;
  transaction.delete(context.deps.db.doc(`${base}/mailSecret/current`));
  transaction.delete(context.deps.db.doc(`${base}/mailSender/current`));
  auditAs(actingIn(transaction, context), { action: 'org.disconnectMail' });
  return finish(transaction, context, { ok: true as const });
}
