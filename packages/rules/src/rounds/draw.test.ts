import { describe, expect, it } from 'vitest';
import { drawInput, generator, lotteryOrder, rotationOrder, roundOrder } from './draw.ts';

const SEED = '00000001000000020000000300000004';
const OTHER_SEED = '9f86d081884c7d659a2feaa0c55ad015';
const MEMBERS = ['m-05', 'm-01', 'm-04', 'm-02', 'm-03', 'm-06', 'm-07', 'm-08'];

describe('the turn order draw', () => {
  it('follows the xoshiro128** reference outputs for the state 1, 2, 3, 4', () => {
    const next = generator(SEED);
    expect([next(), next(), next(), next()]).toEqual([11520, 0, 5927040, 70819200]);
  });

  it('refuses a seed that is not 32 hex digits, and the all-zero seed', () => {
    expect(() => generator('abc')).toThrow();
    expect(() => generator('0'.repeat(32))).toThrow();
  });

  it('takes the members sorted and without repeats', () => {
    expect(drawInput(['b', 'a', 'b', 'C'])).toEqual(['C', 'a', 'b']);
  });

  it('gives the same order for the same seed and members, whatever order they come in', () => {
    const first = lotteryOrder(MEMBERS, OTHER_SEED);
    expect(lotteryOrder([...MEMBERS].reverse(), OTHER_SEED)).toEqual(first);
    expect([...first].sort()).toEqual(drawInput(MEMBERS));
  });

  it('pins the order of one seed, so a change to the draw is seen', () => {
    expect(lotteryOrder(MEMBERS, OTHER_SEED)).toMatchInlineSnapshot(`
      [
        "m-07",
        "m-03",
        "m-06",
        "m-01",
        "m-08",
        "m-04",
        "m-02",
        "m-05",
      ]
    `);
  });

  it('gives a different order for another seed', () => {
    expect(lotteryOrder(MEMBERS, SEED)).not.toEqual(lotteryOrder(MEMBERS, OTHER_SEED));
  });

  it('places every member at the head about equally often (no bias)', () => {
    const counts = new Map<string, number>();
    const seeds = 2000;
    // Real seeds are 16 random bytes; these come from another generator, not sparse counters.
    const source = generator(OTHER_SEED);
    const word = (): string => source().toString(16).padStart(8, '0');
    for (let index = 1; index <= seeds; index += 1) {
      const seed = word() + word() + word() + word();
      const head = lotteryOrder(['a', 'b', 'c'], seed)[0] ?? '';
      counts.set(head, (counts.get(head) ?? 0) + 1);
    }
    for (const member of ['a', 'b', 'c']) {
      expect(counts.get(member)).toBeGreaterThan(seeds / 3 - 120);
      expect(counts.get(member)).toBeLessThan(seeds / 3 + 120);
    }
  });

  it('draws nothing for no members and keeps a single member', () => {
    expect(lotteryOrder([], SEED)).toEqual([]);
    expect(lotteryOrder(['solo'], SEED)).toEqual(['solo']);
  });
});

describe('rotation', () => {
  it('reverses the previous order, drops members who left, and draws newcomers at the end', () => {
    const order = rotationOrder(['a', 'b', 'c', 'gone'], ['a', 'b', 'c', 'x', 'y'], SEED);
    expect(order.slice(0, 3)).toEqual(['c', 'b', 'a']);
    expect(order.slice(3).sort()).toEqual(['x', 'y']);
    expect(order.slice(3)).toEqual(lotteryOrder(['x', 'y'], SEED));
  });

  it('is a lottery when there is no previous order', () => {
    expect(rotationOrder(null, MEMBERS, SEED)).toEqual(lotteryOrder(MEMBERS, SEED));
    expect(rotationOrder([], MEMBERS, SEED)).toEqual(lotteryOrder(MEMBERS, SEED));
  });
});

describe('the order between rounds', () => {
  const order = ['a', 'b', 'c'];

  it('reverses every second round when set to reversed', () => {
    expect(roundOrder(order, 1, 'reversed')).toEqual(['a', 'b', 'c']);
    expect(roundOrder(order, 2, 'reversed')).toEqual(['c', 'b', 'a']);
    expect(roundOrder(order, 3, 'reversed')).toEqual(['a', 'b', 'c']);
  });

  it('keeps the order every round when set to same', () => {
    expect(roundOrder(order, 2, 'same')).toEqual(order);
  });
});
