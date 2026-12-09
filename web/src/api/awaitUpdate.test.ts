import { describe, expect, it } from 'vitest';
import { hasMoved, isAwaiting } from './awaitUpdate.ts';

describe('waiting for the screen to show a change', () => {
  const period = { status: 'draft' };
  const shifts = [{ id: 'a' }];

  it('keeps waiting while the snapshot the screen shows is the one from the press', () => {
    expect(isAwaiting([period, shifts], [period, shifts])).toBe(true);
  });

  it('stops when a newer snapshot arrives after the answer', () => {
    expect(isAwaiting([period, shifts], [{ status: 'published' }, shifts])).toBe(false);
  });

  it('does not wait when the snapshot arrived before the answer', () => {
    // At the answer the screen already holds the newer object, so the comparison is already moved.
    const newer = { status: 'published' };
    expect(isAwaiting([period], [newer])).toBe(false);
  });

  it('does not wait when nothing was watched or no answer is pending', () => {
    expect(isAwaiting([], [])).toBe(false);
    expect(isAwaiting(null, [period])).toBe(false);
  });

  it('compares identity, not content: an equal but new object is a new snapshot', () => {
    expect(hasMoved([period], [{ status: 'draft' }])).toBe(true);
    expect(hasMoved([period], [period])).toBe(false);
    expect(hasMoved([period], [period, shifts])).toBe(true);
  });
});
