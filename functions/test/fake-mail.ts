// A stand-in for the orgs' Gmail accounts in tests: `GOOD_APP_PASSWORD` logs in, any other is
// refused; `outcome` forces the next sends' answer; every message sent is kept in `sent`.
import { randomBytes } from 'node:crypto';
import type { MailDeps, SendOutcome } from '../src/email/gmail.ts';
import type { EmailMessage } from '../src/email/test-email.ts';

/** Invented. */
export const GOOD_APP_PASSWORD = 'goodgoodgoodgood';

export type FakeMail = MailDeps & {
  sent: EmailMessage[];
  logins: string[];
  outcome: SendOutcome | null;
};

export function fakeMail(): FakeMail {
  const key = randomBytes(32).toString('base64');
  const fake: FakeMail = {
    sent: [],
    logins: [],
    outcome: null,
    key: () => key,
    openGmail: (account) => {
      fake.logins.push(account.user);
      return {
        send: (message) => {
          const answer = fake.outcome ?? (account.pass === GOOD_APP_PASSWORD ? 'sent' : 'auth');
          if (answer === 'sent') fake.sent.push(message);
          return Promise.resolve(answer);
        },
        close: () => undefined,
      };
    },
  };
  return fake;
}
