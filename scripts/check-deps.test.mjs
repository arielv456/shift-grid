import { describe, expect, it } from 'vitest';
import { findDisallowed } from './check-deps.mjs';

describe('check:deps', () => {
  it('fails on a dependency outside the allow-list', () => {
    expect(
      findDisallowed('web/package.json', { dependencies: { react: '19', lodash: '4' } }),
    ).toEqual(['web/package.json: "lodash" is not on the dependency allow-list']);
  });

  it('allows workspace packages and allow-listed tools', () => {
    expect(
      findDisallowed('functions/package.json', {
        dependencies: { '@shift-grid/rules': '*', zod: '4' },
        devDependencies: { vitest: '5' },
      }),
    ).toEqual([]);
  });
});
