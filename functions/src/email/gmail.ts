// Sending through a Gmail account with its App Password. A refused login is told apart from a
// failure a retry may fix: only the first marks an org's account `failed`.
import { createTransport } from 'nodemailer';
import { gmailTransportOptions, type EmailMessage } from './test-email.ts';

export type GmailAccount = { user: string; pass: string };
export type SendOutcome = 'sent' | 'auth' | 'failed';
/** One open account: the dispatcher sends an org's emails of a run through one connection. */
export type GmailSession = {
  send: (message: EmailMessage) => Promise<SendOutcome>;
  close: () => void;
};

/** What callables and the dispatcher need for the orgs' accounts; tests pass their own. */
export type MailDeps = {
  openGmail: (account: GmailAccount) => GmailSession;
  /** MAIL_ENCRYPTION_KEY (base64); read only by functions bound to the secret. */
  key: () => string;
};

/** Gmail SMTP's answers to a refused login: 535 bad credentials, 534 the account needs a fix first. */
const AUTH_RESPONSE_CODES = [534, 535];

/** Nodemailer marks a failed login with the code EAUTH. */
export function isAuthFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, responseCode } = error as { code?: unknown; responseCode?: unknown };
  return code === 'EAUTH' || AUTH_RESPONSE_CODES.includes(Number(responseCode));
}

export function openGmail(account: GmailAccount): GmailSession {
  const options = gmailTransportOptions(account.user, account.pass);
  const transport = createTransport({ ...options, pool: true, maxConnections: 1 });
  return {
    send: (message) => sendOn(() => transport.sendMail(message)),
    close: () => {
      transport.close();
    },
  };
}

/** The caller logs the outcome; the error itself may quote the address, so it goes no further. */
async function sendOn(send: () => Promise<unknown>): Promise<SendOutcome> {
  try {
    await send();
    return 'sent';
  } catch (error) {
    return isAuthFailure(error) ? 'auth' : 'failed';
  }
}
