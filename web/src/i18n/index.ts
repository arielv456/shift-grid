// UI strings: ICU messages from the translation file only.
import { createIntl, createIntlCache } from '@formatjs/intl';
import he from './he.json';
import { flattenMessages } from './flatten.ts';

type Messages = typeof he;
type Join<Prefix extends string, Key extends string> = Prefix extends '' ? Key : `${Prefix}.${Key}`;
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? Join<Prefix, K> : Leaves<T[K], Join<Prefix, K>>;
}[keyof T & string];
/** Every message key, e.g. `auth.signInWithGoogle` — a typo is a compile error. */
export type MessageKey = Leaves<Messages>;

export const LOCALE = 'he';
/** Text direction for the locale; set on <html> at runtime. */
export const DIRECTION = 'rtl';

const intl = createIntl(
  {
    locale: LOCALE,
    messages: flattenMessages(he),
    onError: (error) => {
      throw error;
    },
  },
  createIntlCache(),
);

const ISOLATE_START = '\u2068';
const ISOLATE_END = '\u2069';

/** Wraps a text in Unicode isolates, so a Latin name keeps its place among Hebrew parts. */
export const isolate = (text: string): string => `${ISOLATE_START}${text}${ISOLATE_END}`;

const RTL_ISOLATE_START = '\u2067';

/**
 * Pins a run to the page's right-to-left direction whatever stands next to it, as the design shows a
 * time range among Hebrew parts.
 */
export const isolateRtl = (text: string): string => `${RTL_ISOLATE_START}${text}${ISOLATE_END}`;

/**
 * Formats a message by key with optional ICU values.
 * A text value (a member's or an org's name, a link) is wrapped in Unicode isolates: a Latin name inside
 * a Hebrew sentence then keeps the sentence's punctuation on the correct side.
 */
export function t(key: MessageKey, values?: Record<string, string | number>): string {
  const isolated =
    values &&
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [
        name,
        typeof value === 'string' ? isolate(value) : value,
      ]),
    );
  return intl.formatMessage({ id: key }, isolated);
}

/**
 * Formats a message with no isolates, for text that leaves the page and must match the server's copy
 * byte for byte (a calendar event's title).
 */
export function tPlain(key: MessageKey, values?: Record<string, string | number>): string {
  return intl.formatMessage({ id: key }, values);
}
