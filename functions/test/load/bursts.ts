// The picks of the load run: every pick of a burst is sent at the same moment,
// and a BUSY answer is repeated with the same request ID like the web client does (3 times: 250, 500,
// 1000 ms). Latency is per pick from the first send to the final answer, retries included.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { LoadWorld, Who } from './load-world.ts';
import { POSTS, SLOT_COUNT, type Seeded } from './seed.ts';

const BUSY_RETRIES = 3;
const BUSY_PAUSE_MS = 250;

type Shot = { who: Who; shiftId: string; pair: number | null };
type Outcome = { code: string; ms: number; retries: number; who: string; pair: number | null };

export type BurstReport = {
  name: string;
  picks: number;
  codes: Record<string, number>;
  busyRetries: number;
  p50: number;
  p95: number;
  max: number;
  /** Members who got both shifts of an overlapping pair (must be 0). */
  pairsBothTaken: number;
};

async function pickOnce(world: LoadWorld, seeded: Seeded, shot: Shot): Promise<Outcome> {
  const requestId = randomUUID();
  const input = {
    periodId: seeded.periodId,
    shiftId: shot.shiftId,
    configVersion: seeded.configVersion,
  };
  const started = performance.now();
  let retries = 0;
  for (;;) {
    const answer = await world.call(
      'pickShift',
      shot.who,
      { orgId: seeded.orgId, requestId, input },
      false,
    );
    const code = answer.ok ? 'OK' : answer.code;
    if (code !== 'BUSY' || retries === BUSY_RETRIES) {
      return { code, ms: performance.now() - started, retries, who: shot.who.uid, pair: shot.pair };
    }
    await sleep(BUSY_PAUSE_MS * 2 ** retries);
    retries += 1;
  }
}

const percentile = (sorted: number[], p: number): number =>
  Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0);

async function burst(
  world: LoadWorld,
  seeded: Seeded,
  name: string,
  shots: Shot[],
): Promise<BurstReport> {
  const outcomes = await Promise.all(shots.map((shot) => pickOnce(world, seeded, shot)));
  const sorted = outcomes.map((outcome) => outcome.ms).sort((a, b) => a - b);
  const codes: Record<string, number> = {};
  for (const { code } of outcomes) codes[code] = (codes[code] ?? 0) + 1;
  const okPairs = new Map<number, number>();
  for (const { code, pair } of outcomes) {
    if (pair !== null && code === 'OK') okPairs.set(pair, (okPairs.get(pair) ?? 0) + 1);
  }
  const report: BurstReport = {
    name,
    picks: shots.length,
    codes,
    busyRetries: outcomes.reduce((sum, outcome) => sum + outcome.retries, 0),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: percentile(sorted, 100),
    pairsBothTaken: [...okPairs.values()].filter((count) => count > 1).length,
  };
  return report;
}

const median = (values: number[]): number =>
  percentile(
    [...values].sort((a, b) => a - b),
    50,
  );

export type ProbeReport = {
  roundTripMs: number[];
  roundTripMedian: number;
  soloPickMs: number[];
  soloPickMedian: number;
  soloCodes: string[];
};

/**
 * Where the time of a pick goes, before any burst: the round trip of one document read, and ten picks sent
 * one at a time on free shifts of the last day by members who sit out the bursts. A solo pick near
 * round trip × reads means the laptop's distance dominates; far below the burst times means queuing.
 */
export async function probe(world: LoadWorld, seeded: Seeded): Promise<ProbeReport> {
  const roundTrips: number[] = [];
  for (let index = 0; index < 10; index++) {
    const started = performance.now();
    await world.db.doc(`orgs/${seeded.orgId}`).get();
    roundTrips.push(performance.now() - started);
  }
  const solo: number[] = [];
  const codes: string[] = [];
  for (let index = 0; index < 10; index++) {
    const who = seeded.members[180 + index];
    if (!who) break;
    const shiftId = seeded.shiftId(index % POSTS, Math.floor(index / POSTS), 27);
    const outcome = await pickOnce(world, seeded, { who, shiftId, pair: null });
    solo.push(outcome.ms);
    codes.push(outcome.code);
  }
  return {
    roundTripMs: roundTrips.map(Math.round),
    roundTripMedian: median(roundTrips),
    soloPickMs: solo.map(Math.round),
    soloPickMedian: median(solo),
    soloCodes: codes,
  };
}

/** 50 members, one place. Run `round` uses day 0, post `round`, so rounds don't overlap. */
export function onePlace(world: LoadWorld, seeded: Seeded, round: number): Promise<BurstReport> {
  const shiftId = seeded.shiftId(round, 0, 0);
  const crowd = seeded.members.slice(round * 50, round * 50 + 50);
  return burst(
    world,
    seeded,
    `one-place-${String(round)}`,
    crowd.map((who) => ({ who, shiftId, pair: null })),
  );
}

/**
 * 200 picks at once at the target scale: 150 members, two to a shift, on 75 shifts; and 25 members who each send
 * two overlapping picks together (same day and hours, two posts), of which at most one may succeed.
 * Round `round` uses days 1 + 9·round onward, so rounds don't touch each other's shifts.
 */
export function atScale(world: LoadWorld, seeded: Seeded, round: number): Promise<BurstReport> {
  const firstDay = 1 + round * 9;
  const shots: Shot[] = [];
  const singles = Array.from({ length: 5 * POSTS * SLOT_COUNT }, (_, index) =>
    seeded.shiftId(
      index % POSTS,
      Math.floor(index / POSTS) % SLOT_COUNT,
      firstDay + Math.floor(index / (POSTS * SLOT_COUNT)),
    ),
  );
  seeded.members.slice(0, 150).forEach((who, index) => {
    shots.push({ who, shiftId: singles[Math.floor(index / 2)] ?? '', pair: null });
  });
  seeded.members.slice(150, 175).forEach((who, index) => {
    const day = firstDay + 5 + Math.floor(index / 9);
    const slot = Math.floor(index / 3) % SLOT_COUNT;
    const post = (index % 3) * 2;
    shots.push({ who, shiftId: seeded.shiftId(post, slot, day), pair: index });
    shots.push({ who, shiftId: seeded.shiftId(post + 1, slot, day), pair: index });
  });
  return burst(world, seeded, `at-scale-${String(round)}`, shots);
}
