import { describe, expect, it } from 'vitest';
import { parseRoundState } from './rounds.ts';

const STORED = {
  v: 1,
  orgId: 'org-a',
  stageId: 'stage-1',
  seed: '9f86d081884c7d659a2feaa0c55ad015',
  inputMemberIds: ['a', 'b'],
  order: ['b', 'a'],
  round: 1,
  index: 0,
  turnStartedAt: { toMillis: () => 1000 },
  turnEndsAt: { toMillis: () => 2000 },
  picksThisTurn: 0,
  turnAllowance: 1,
};

describe('the round state document', () => {
  it('reads stored timestamps as instants', () => {
    expect(parseRoundState(STORED)).toMatchObject({ turnStartedAt: 1000, turnEndsAt: 2000 });
  });

  it('accepts a finished state with no turn', () => {
    expect(() =>
      parseRoundState({ ...STORED, round: 4, turnStartedAt: null, turnEndsAt: null }),
    ).not.toThrow();
  });

  it('refuses a seed that is not 32 lowercase hex digits', () => {
    expect(() => parseRoundState({ ...STORED, seed: 'ABC' })).toThrow();
  });
});
