// Server text (push, email, calendar): ICU messages from the server translation file only, rendered when a
// message is sent. The same message format and key scheme as the web client.
import { createIntl, createIntlCache } from '@formatjs/intl';
import he from './he.json';

export const LOCALE = 'he';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tree).flatMap(([key, value]) => {
      const path = prefix === '' ? key : `${prefix}.${key}`;
      return typeof value === 'string' ? [[path, value]] : Object.entries(flatten(value, path));
    }),
  );
}

const messages = flatten(he);

const intl = createIntl(
  {
    locale: LOCALE,
    messages,
    onError: (error) => {
      throw error;
    },
  },
  createIntlCache(),
);

export type MessageValues = Record<string, string | number>;

export const hasMessage = (key: string): boolean => Object.hasOwn(messages, key);

/** The message for `key` with its values; a missing key throws (every template has its text). */
export function format(key: string, values: MessageValues = {}): string {
  if (!hasMessage(key)) throw new Error(`No server message ${key}`);
  return intl.formatMessage({ id: key }, values);
}
