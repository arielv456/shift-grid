import { describe, expect, it } from 'vitest';
import { findGenderedForms, findHardcodedHebrew } from './check-copy.mjs';

describe('check:copy', () => {
  it('fails on a singular imperative in a translation file', () => {
    expect(findGenderedForms({ pick: { cta: 'בחר משמרת' } })).toEqual([
      'pick.cta: singular form "בחר"',
    ]);
  });

  it('fails on a masculine singular future form', () => {
    expect(findGenderedForms({ swap: { who: 'מי ייקח את המשמרת' } })).toEqual([
      'swap.who: singular form "ייקח"',
    ]);
  });

  it('allows plural imperatives and verbal nouns', () => {
    expect(findGenderedForms({ a: 'בחרו משמרת', b: 'ביטול', c: 'אישור הבחירה' })).toEqual([]);
  });

  it('fails on Hebrew hard-coded in a source file', () => {
    expect(findHardcodedHebrew('web/src/x.tsx', 'const a = 1;\nconst t = "שלום";')).toEqual([
      'web/src/x.tsx:2: Hebrew outside the translation files',
    ]);
  });
});
