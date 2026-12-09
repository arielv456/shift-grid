import { describe, expect, it } from 'vitest';
import { ROUNDS_PARAMS, TZ } from './fixtures.ts';
import {
  isFullBeforePick,
  pickingAt,
  selfCancelBlock,
  selfCancelUntil,
  type PickingPeriod,
  type PickingStage,
} from './picking.ts';
import { instantOf } from './time/zone.ts';

const at = (date: string, time: string): number => instantOf(date, time, TZ);
const NO_TURN = { memberId: 'm1', state: null };
const open = (cap: number | null): PickingStage => ({
  id: 'open',
  method: 'open',
  startsAt: at('2026-12-02', '20:00'),
  endsAt: at('2026-12-03', '20:00'),
  params: { perMemberCap: cap },
});
const manual: PickingStage = {
  id: 'manual',
  method: 'manual',
  startsAt: at('2026-12-04', '08:00'),
  endsAt: at('2026-12-04', '12:00'),
  params: {},
};
const rounds: PickingStage = {
  id: 'rounds',
  method: 'rounds',
  startsAt: at('2026-12-04', '12:00'),
  endsAt: at('2026-12-04', '20:00'),
  params: ROUNDS_PARAMS,
};
const period = (
  stages: PickingStage[],
  status: PickingPeriod['status'] = 'active',
): PickingPeriod => ({
  status,
  endDate: '2026-12-12',
  stages,
});

describe('when members may pick', () => {
  it('opens inside an open stage, with its cap', () => {
    expect(pickingAt(period([open(2), manual]), TZ, at('2026-12-03', '10:00'), NO_TURN)).toEqual({
      open: true,
      stageId: 'open',
      cap: 2,
    });
  });

  it('is closed before the stage, and says when it opens', () => {
    expect(
      pickingAt(period([open(null)], 'scheduled'), TZ, at('2026-12-02', '19:59'), NO_TURN),
    ).toEqual({
      open: false,
      reason: 'closed',
      at: at('2026-12-02', '20:00'),
    });
  });

  it('is closed in a stage where the admin assigns, and between stages', () => {
    const stages = [open(null), manual, rounds];
    expect(pickingAt(period(stages), TZ, at('2026-12-04', '09:00'), NO_TURN)).toMatchObject({
      open: false,
      at: at('2026-12-04', '12:00'),
    });
    expect(pickingAt(period(stages), TZ, at('2026-12-03', '22:00'), NO_TURN)).toMatchObject({
      open: false,
    });
  });

  it('is closed in a draft and an archived period, with no opening to name', () => {
    const now = at('2026-12-03', '10:00');
    expect(pickingAt(period([open(null)], 'draft'), TZ, now, NO_TURN)).toEqual({
      open: false,
      reason: 'closed',
      at: null,
    });
    expect(pickingAt(period([open(null)], 'archived'), TZ, now, NO_TURN)).toMatchObject({
      at: null,
    });
  });

  it('follows the clock even when the stored status is behind', () => {
    // The dispatcher has not run yet, the stage has ended: closed.
    expect(pickingAt(period([open(null)]), TZ, at('2026-12-03', '20:00'), NO_TURN)).toMatchObject({
      open: false,
    });
  });
});

describe('when members may cancel on their own', () => {
  const input = (now: number, startsAt: number, cutoffHours = 12) => ({
    period: period([open(null), manual, rounds]),
    timeZone: TZ,
    shiftStartsAt: startsAt,
    cutoffHours,
    now,
  });
  const shiftAt = at('2026-12-06', '22:00');

  it('allows it in an open stage before the cutoff', () => {
    expect(selfCancelBlock(input(at('2026-12-03', '10:00'), shiftAt))).toBeNull();
  });

  it('allows it in a rounds stage', () => {
    expect(selfCancelBlock(input(at('2026-12-04', '13:00'), shiftAt))).toBeNull();
  });

  it('blocks it in a stage where the admin assigns, naming the next self-service stage', () => {
    expect(selfCancelBlock(input(at('2026-12-04', '09:00'), shiftAt))).toEqual({
      code: 'CANCEL_STAGE',
      params: { at: at('2026-12-04', '12:00') },
    });
  });

  it('blocks it less than the cutoff before the shift, and allows it exactly at the cutoff', () => {
    const early = at('2026-12-04', '12:30');
    expect(selfCancelBlock(input(early, early + 11 * 3_600_000))).toEqual({
      code: 'CANCEL_CUTOFF',
      params: { hours: 12 },
    });
    expect(selfCancelBlock(input(early, early + 12 * 3_600_000))).toBeNull();
  });

  it('allows it until the start when the cutoff is 0, never after', () => {
    const now = at('2026-12-04', '13:00');
    expect(selfCancelBlock(input(now, now + 60_000, 0))).toBeNull();
    expect(selfCancelBlock(input(now, now, 0))).toEqual({ code: 'SHIFT_STARTED', params: {} });
  });

  it('blocks it in a draft', () => {
    expect(
      selfCancelBlock({
        ...input(at('2026-12-03', '10:00'), shiftAt),
        period: period([open(null)], 'draft'),
      }),
    ).toMatchObject({ code: 'CANCEL_STAGE' });
  });
});

describe('until when a member may cancel', () => {
  const now = at('2026-12-03', '10:00');
  const input = (shiftStartsAt: number, cutoffHours: number) => ({
    period: period([open(null), manual]),
    timeZone: TZ,
    shiftStartsAt,
    cutoffHours,
    now,
  });

  it('is the end of the stage when the shift is far away', () => {
    expect(selfCancelUntil(input(at('2026-12-08', '14:00'), 12))).toBe(at('2026-12-03', '20:00'));
  });

  it('is the cutoff before the shift when that comes first', () => {
    expect(selfCancelUntil(input(at('2026-12-03', '22:00'), 4))).toBe(at('2026-12-03', '18:00'));
  });

  it('is null when cancelling is not allowed now', () => {
    expect(selfCancelUntil(input(at('2026-12-03', '12:00'), 4))).toBeNull();
  });
});

describe('isFullBeforePick', () => {
  const now = at('2026-12-03', '10:00');
  const shift = {
    startsAt: at('2026-12-05', '22:00'),
    headcount: 2,
    assignedMemberIds: ['a', 'b'],
  };
  const picking = pickingAt(period([open(null)]), TZ, now, NO_TURN);

  it('answers FULL early for a full shift the member is not on, while the window is open', () => {
    expect(isFullBeforePick({ shift, memberId: 'c', picking, now })).toBe(true);
  });

  it('leaves a free place, and a member already on the shift, to the transaction', () => {
    expect(
      isFullBeforePick({
        shift: { ...shift, assignedMemberIds: ['a'] },
        memberId: 'c',
        picking,
        now,
      }),
    ).toBe(false);
    expect(isFullBeforePick({ shift, memberId: 'a', picking, now })).toBe(false);
  });

  it('leaves a closed window and a started shift to their own codes', () => {
    const closed = pickingAt(period([manual]), TZ, now, NO_TURN);
    expect(isFullBeforePick({ shift, memberId: 'c', picking: closed, now })).toBe(false);
    expect(isFullBeforePick({ shift, memberId: 'c', picking, now: shift.startsAt })).toBe(false);
  });
});
