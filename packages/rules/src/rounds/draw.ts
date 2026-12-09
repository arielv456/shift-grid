// The order of turns. A lottery is a seeded Fisher–Yates shuffle that anyone can repeat from the
// stored seed and member list: the generator is xoshiro128** whose four 32-bit state words are the seed's
// 32 hex digits read as four big-endian words, and an index below n is drawn by rejection (no modulo bias).
// Pure: the seed is a parameter; the server makes it from 16 random bytes.
import { compareText } from '../collections.ts';
import { invariant } from '../invariant.ts';

const SEED_PATTERN = /^[0-9a-f]{32}$/;
const TWO_POW_32 = 0x1_0000_0000;

export const isSeed = (seed: string): boolean => SEED_PATTERN.test(seed);

const rotl = (value: number, shift: number): number =>
  ((value << shift) | (value >>> (32 - shift))) >>> 0;

type State = [number, number, number, number];

function seedState(seed: string): State {
  invariant(isSeed(seed), 'A seed is 32 lowercase hex digits');
  const [s0 = 0, s1 = 0, s2 = 0, s3 = 0] = [0, 8, 16, 24].map((start) =>
    parseInt(seed.slice(start, start + 8), 16),
  );
  invariant(s0 !== 0 || s1 !== 0 || s2 !== 0 || s3 !== 0, 'An all-zero seed never changes');
  return [s0, s1, s2, s3];
}

/** One xoshiro128** step: returns the output and moves the state on. */
function step(s: State): number {
  const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
  const t = (s[1] << 9) >>> 0;
  s[2] = (s[2] ^ s[0]) >>> 0;
  s[3] = (s[3] ^ s[1]) >>> 0;
  s[1] = (s[1] ^ s[2]) >>> 0;
  s[0] = (s[0] ^ s[3]) >>> 0;
  s[2] = (s[2] ^ t) >>> 0;
  s[3] = rotl(s[3], 11);
  return result;
}

/** xoshiro128**: the next 32-bit output for each call (Blackman and Vigna's reference algorithm). */
export function generator(seed: string): () => number {
  const state = seedState(seed);
  return () => step(state);
}

/** An index in [0, bound): outputs at or above the largest multiple of `bound` are drawn again. */
function below(next: () => number, bound: number): number {
  const limit = TWO_POW_32 - (TWO_POW_32 % bound);
  for (;;) {
    const value = next();
    if (value < limit) return value % bound;
  }
}

/** Fisher–Yates from the last place down: place i swaps with an index drawn in [0, i]. */
function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = below(next, index + 1);
    const current = result[index];
    const picked = result[other];
    invariant(current !== undefined && picked !== undefined, 'Shuffle indexes stay in range');
    result[index] = picked;
    result[other] = current;
  }
  return result;
}

/** The member IDs as the draw takes them: unique, in UTF-16 code-unit order. */
export const drawInput = (memberIds: readonly string[]): string[] =>
  [...new Set(memberIds)].sort(compareText);

/** `lottery`: the shuffled input. The same seed and members always give the same order. */
export function lotteryOrder(memberIds: readonly string[], seed: string): string[] {
  return shuffle(drawInput(memberIds), generator(seed));
}

/**
 * `rotation`: the previous order reversed, keeping only members still in the input; new members
 * follow, in a lottery among themselves. With no previous order it is a plain lottery.
 */
export function rotationOrder(
  previousOrder: readonly string[] | null,
  memberIds: readonly string[],
  seed: string,
): string[] {
  const input = drawInput(memberIds);
  if (previousOrder === null || previousOrder.length === 0) return lotteryOrder(input, seed);
  const present = new Set(input);
  const kept = [...previousOrder].reverse().filter((memberId) => present.has(memberId));
  const known = new Set(kept);
  const newcomers = input.filter((memberId) => !known.has(memberId));
  return [...kept, ...lotteryOrder(newcomers, seed)];
}

/** The order of round `round` (from 1): `reversed` turns every second round around. */
export function roundOrder(
  order: readonly string[],
  round: number,
  between: 'same' | 'reversed',
): string[] {
  return between === 'reversed' && round % 2 === 0 ? [...order].reverse() : [...order];
}
