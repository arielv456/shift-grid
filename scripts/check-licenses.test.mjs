import { describe, expect, it } from 'vitest';
import { findCopyleft } from './check-licenses.mjs';

describe('check:licenses', () => {
  it('fails on a GPL package', () => {
    expect(findCopyleft({ 'some-lib@1.0.0': { licenses: 'GPL-3.0' } })).toEqual([
      'some-lib@1.0.0: GPL-3.0',
    ]);
  });

  it('allows permissive licences, dual licences with a permissive option, and @hebcal/core', () => {
    expect(
      findCopyleft({
        'a@1.0.0': { licenses: 'MIT' },
        'b@2.0.0': { licenses: '(MIT OR GPL-2.0)' },
        '@hebcal/core@6.17.1': { licenses: 'GPL-2.0' },
      }),
    ).toEqual([]);
  });
});
