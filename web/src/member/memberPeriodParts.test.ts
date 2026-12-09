import type { Period } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import type { Loaded } from '../data/useFirestore.ts';
import { combine, type Parts } from './memberPeriodParts.ts';

// combine only passes the period through; its fields don't matter here.
const chosen = { id: 'p-1', data: {} as Period };

const parts = (round: Parts['round']): Parts => ({
  shifts: { status: 'ready', data: [] },
  state: { status: 'ready', data: null },
  override: { status: 'ready', data: null },
  secret: { status: 'ready', data: null },
  posts: { status: 'ready', data: [] },
  categories: { status: 'ready', data: [] },
  qualifications: { status: 'ready', data: [] },
  round,
});

const LOADING: Loaded<never> = { status: 'loading' };

describe('combine (the member period on home and the board)', () => {
  it('is ready outside a turns stage, where the round read never arrives', () => {
    const loaded = combine(chosen, parts(LOADING), [[], []], false);
    expect(loaded.status).toBe('ready');
    expect(loaded.status === 'ready' && loaded.data.round).toBeNull();
  });

  it('waits for the round state in a turns stage, and ignores a stray one outside it', () => {
    expect(combine(chosen, parts(LOADING), [[], []], true).status).toBe('loading');
    expect(combine(chosen, parts({ status: 'error' }), [[], []], false).status).toBe('ready');
    expect(combine(chosen, parts({ status: 'error' }), [[], []], true).status).toBe('error');
  });

  it('waits for a neighbouring period still loading', () => {
    expect(combine(chosen, parts(LOADING), [null, []], false).status).toBe('loading');
  });
});
