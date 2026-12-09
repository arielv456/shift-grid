// Turns an answer code into text (AGENTS.md): the server sends codes, the copy file holds the words,
// and every sentence says what happened and what to do next. A code with no sentence of its own gets the
// general one, so a new server code can never show up as raw text.
import he from '../i18n/he.json';
import { t, type MessageKey } from '../i18n/index.ts';

const known: Record<string, unknown> = he.errors;

export function errorText(code: string): string {
  const key = (code in known ? `errors.${code}` : 'errors.GENERIC') as MessageKey;
  return t(key);
}
