import { describe, expect, it } from 'vitest';
import { flattenMessages } from './flatten.ts';

describe('flattenMessages', () => {
  it('turns nested message objects into dotted keys', () => {
    expect(flattenMessages({ auth: { title: 'a', nested: { deep: 'b' } }, top: 'c' })).toEqual({
      'auth.title': 'a',
      'auth.nested.deep': 'b',
      top: 'c',
    });
  });
});
