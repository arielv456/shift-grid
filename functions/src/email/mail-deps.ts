// The real Gmail and the project key in the cloud. Under the emulator, and only for a demo- project,
// a stand-in so E2E can connect an account without the network: one invented App Password logs in, any
// other is refused, and messages go to Nodemailer's JSON transport, which keeps them on the machine.
import { defineSecret } from 'firebase-functions/params';
import { createTransport } from 'nodemailer';
import { openGmail, type GmailAccount, type GmailSession, type MailDeps } from './gmail.ts';

export const MAIL_ENCRYPTION_KEY = defineSecret('MAIL_ENCRYPTION_KEY');

/** The stand-in account's App Password (invented); e2e/tests/org-mail.spec.ts types the same. */
export const EMULATOR_APP_PASSWORD = 'testtesttesttest';
const EMULATOR_KEY_BYTE = 1;
const KEY_BYTES = 32;

const isEmulatedDemo = (): boolean =>
  process.env.FUNCTIONS_EMULATOR === 'true' &&
  (process.env.GCLOUD_PROJECT ?? '').startsWith('demo-');

export function mailDeps(): MailDeps {
  if (isEmulatedDemo()) {
    return {
      openGmail: emulatedGmail,
      key: () => Buffer.alloc(KEY_BYTES, EMULATOR_KEY_BYTE).toString('base64'),
    };
  }
  return { openGmail, key: () => MAIL_ENCRYPTION_KEY.value() };
}

function emulatedGmail(account: GmailAccount): GmailSession {
  const transport = createTransport({ jsonTransport: true });
  return {
    send: async (message) => {
      if (account.pass !== EMULATOR_APP_PASSWORD) return 'auth';
      await transport.sendMail(message);
      return 'sent';
    },
    close: () => {
      transport.close();
    },
  };
}
