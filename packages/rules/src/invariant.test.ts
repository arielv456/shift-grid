import { describe, expect, it } from 'vitest';
import { invariant, InvariantError } from './invariant.ts';

describe('invariant', () => {
  it('returns quietly when the condition holds', () => {
    expect(() => {
      invariant(1 + 1 === 2, 'math works');
    }).not.toThrow();
  });

  it('throws an InvariantError with the message when the condition fails', () => {
    expect(() => {
      invariant(false, 'shift must exist');
    }).toThrow(new InvariantError('shift must exist'));
  });
});
