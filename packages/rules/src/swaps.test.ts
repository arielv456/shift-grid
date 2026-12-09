import { describe, expect, it } from 'vitest';
import { checkAssignment } from './check.ts';
import { held, LOOSE, MEMBER, NOW, shiftOn, TEMPLATE } from './fixtures.ts';
import {
  checkExchange,
  checkGiveawayPost,
  checkGiveawayTake,
  checkOwnSide,
  minimumDropped,
  swapExpiresAt,
  swapWindowBlock,
  type SwapGiver,
  type SwapMember,
  type SwapSettings,
} from './swaps.ts';
import type { Member, RuleSet, Shift } from './types.ts';

const HOUR = 3_600_000;
const OTHER: Member = { id: 'm-2', qualificationIds: [], restrictedCategoryIds: [] };
const THIRD: Member = { id: 'm-3', qualificationIds: [], restrictedCategoryIds: [] };
const settings = (extra: Partial<SwapSettings> = {}): SwapSettings => ({
  rules: LOOSE,
  cutoffHours: 12,
  belowMin: 'block',
  approval: 'auto',
  ...extra,
});

/** A member holding `shifts`, each with them assigned; `gives` is the first. */
function giver(member: Member, shifts: Shift[]): SwapGiver {
  const mine = shifts.map((shift) => ({ ...shift, assignedMemberIds: [member.id] }));
  const [gives] = mine;
  if (gives === undefined) throw new Error('a giver needs a shift');
  return { member, override: null, held: mine.map((shift) => held(shift)), adjacent: [], gives };
}
const free = (member: Member, shifts: Shift[] = []): SwapMember => ({
  member,
  override: null,
  held: shifts.map((shift) => held(shift)),
  adjacent: [],
});

describe('the swap window', () => {
  const early = shiftOn('2026-12-08', 'day');
  const late = shiftOn('2026-12-09', 'day');

  it('runs until the cutoff before the earlier shift, the boundary itself allowed', () => {
    const cutoffAt = early.startsAt - 12 * HOUR;
    expect(swapExpiresAt([late.startsAt, early.startsAt], 12)).toBe(cutoffAt);
    expect(swapWindowBlock([late.startsAt, early.startsAt], 12, cutoffAt)).toBeNull();
    expect(swapWindowBlock([late.startsAt, early.startsAt], 12, cutoffAt + 1)).toEqual({
      code: 'SWAP_CUTOFF',
      params: { hours: 12 },
    });
  });

  it('says a started shift has started, whatever the cutoff', () => {
    expect(swapWindowBlock([early.startsAt], 0, early.startsAt)?.code).toBe('SHIFT_STARTED');
    expect(swapWindowBlock([early.startsAt], 0, early.startsAt - 1)).toBeNull();
  });
});

describe('checkExchange', () => {
  it('allows an exchange both sides can take, waiting for an admin only when the org asks', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day')]);
    const to = giver(OTHER, [shiftOn('2026-12-09', 'evening')]);
    expect(checkExchange({ from, to, settings: settings(), now: NOW })).toEqual({
      ok: true,
      needsAdmin: false,
    });
    expect(
      checkExchange({ from, to, settings: settings({ approval: 'admin' }), now: NOW }),
    ).toEqual({ ok: true, needsAdmin: true });
  });

  it('checks the state after the exchange: the shift handed over no longer counts', () => {
    // Day then evening on the same date: no rest between them, but A hands the day over.
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day')]);
    const to = giver(OTHER, [shiftOn('2026-12-08', 'evening')]);
    const exactlyTwo = { ...LOOSE, total: { min: null, max: 1 } };
    expect(
      checkExchange({ from, to, settings: settings({ rules: exactlyTwo }), now: NOW }),
    ).toEqual({ ok: true, needsAdmin: false });
  });

  it('refuses an exchange that breaks a rule only once swapped, naming the side', () => {
    // A keeps the night of 10.12; taking B's night of 9.12 makes two nights in a row.
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day'), shiftOn('2026-12-10', 'night')]);
    const to = giver(OTHER, [shiftOn('2026-12-09', 'night')]);
    expect(checkExchange({ from, to, settings: settings(), now: NOW })).toMatchObject({
      ok: false,
      side: 'from',
      code: 'CONSECUTIVE',
      ruleId: 'nc-night',
    });
  });

  it('refuses for the other side when B cannot take A shift', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'night')]);
    const to = giver({ ...OTHER, restrictedCategoryIds: ['night'] }, [
      shiftOn('2026-12-09', 'day'),
    ]);
    expect(checkExchange({ from, to, settings: settings(), now: NOW })).toMatchObject({
      ok: false,
      side: 'to',
      code: 'RESTRICTED',
    });
  });

  it('refuses after the cutoff of the earlier shift, and an exchange with oneself', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day')]);
    const to = giver(OTHER, [shiftOn('2026-12-20', 'day')]);
    const late = from.gives.startsAt - 11 * HOUR;
    expect(checkExchange({ from, to, settings: settings(), now: late })).toMatchObject({
      code: 'SWAP_CUTOFF',
      params: { hours: 12 },
    });
    const self = giver(MEMBER, [shiftOn('2026-12-09', 'day')]);
    expect(checkExchange({ from, to: self, settings: settings(), now: NOW })).toMatchObject({
      code: 'ALREADY_MINE',
    });
  });

  it('applies giveawayBelowMin to an exchange that leaves a side missing a minimum', () => {
    // At least one night: A swaps their only night for B's day.
    const nights = { id: 'q-night', label: 'night', selector: ['night'], min: 1, max: null };
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'night')]);
    const to = giver(OTHER, [shiftOn('2026-12-09', 'day')]);
    const base = { rules: { ...LOOSE, quotas: [nights] } };
    expect(checkExchange({ from, to, settings: settings(base), now: NOW })).toMatchObject({
      ok: false,
      side: 'from',
      code: 'BELOW_MIN',
      ruleId: 'q-night',
    });
    expect(
      checkExchange({ from, to, settings: settings({ ...base, belowMin: 'admin' }), now: NOW }),
    ).toEqual({ ok: true, needsAdmin: true });
  });
});

describe('giveaways and giveawayBelowMin', () => {
  // Template: exactly two shifts. A holds two, so giving one away leaves them one short.
  const twoShifts = () =>
    giver(MEMBER, [shiftOn('2026-12-08', 'evening'), shiftOn('2026-12-11', 'night')]);
  const taker = free(THIRD);
  const base = { rules: TEMPLATE };

  it('block: the giveaway cannot be posted, nor taken', () => {
    const from = twoShifts();
    const refused = { ok: false, side: 'from', code: 'BELOW_MIN', ruleId: 'total' };
    expect(checkGiveawayPost({ from, settings: settings(base), now: NOW })).toMatchObject(refused);
    expect(checkGiveawayTake({ from, taker, settings: settings(base), now: NOW })).toMatchObject(
      refused,
    );
  });

  it('allow: posted and taken at once', () => {
    const from = twoShifts();
    const allow = settings({ ...base, belowMin: 'allow' });
    expect(checkGiveawayPost({ from, settings: allow, now: NOW })).toEqual({
      ok: true,
      needsAdmin: false,
    });
    expect(checkGiveawayTake({ from, taker, settings: allow, now: NOW })).toEqual({
      ok: true,
      needsAdmin: false,
    });
  });

  it('admin: posted, and the take waits for an admin', () => {
    const from = twoShifts();
    const admin = settings({ ...base, belowMin: 'admin' });
    expect(checkGiveawayPost({ from, settings: admin, now: NOW })).toEqual({
      ok: true,
      needsAdmin: true,
    });
    expect(checkGiveawayTake({ from, taker, settings: admin, now: NOW })).toEqual({
      ok: true,
      needsAdmin: true,
    });
  });

  it('a giver above every minimum gives freely', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day')]);
    expect(checkGiveawayPost({ from, settings: settings(), now: NOW })).toEqual({
      ok: true,
      needsAdmin: false,
    });
  });

  it('holds a giveaway for an admin when the org approves every swap', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'day')]);
    const taker = free(THIRD, []);
    const approval = settings({ approval: 'admin' });
    expect(checkGiveawayPost({ from, settings: approval, now: NOW })).toEqual({
      ok: true,
      needsAdmin: true,
    });
    expect(checkGiveawayTake({ from, taker, settings: approval, now: NOW })).toEqual({
      ok: true,
      needsAdmin: true,
    });
  });

  it('checks the taker as for a pick, with the giver already off the shift', () => {
    const from = giver(MEMBER, [shiftOn('2026-12-08', 'night')]);
    expect(checkGiveawayTake({ from, taker, settings: settings(), now: NOW })).toEqual({
      ok: true,
      needsAdmin: false,
    });
    const busy = free(THIRD, [shiftOn('2026-12-09', 'night')]);
    expect(checkGiveawayTake({ from, taker: busy, settings: settings(), now: NOW })).toMatchObject({
      ok: false,
      side: 'to',
      code: 'CONSECUTIVE',
    });
    const self = free(MEMBER);
    expect(checkGiveawayTake({ from, taker: self, settings: settings(), now: NOW })).toMatchObject({
      code: 'ALREADY_MINE',
    });
    const late = from.gives.startsAt - HOUR;
    expect(checkGiveawayTake({ from, taker, settings: settings(), now: late })).toMatchObject({
      side: 'to',
      code: 'SWAP_CUTOFF',
    });
    expect(checkGiveawayPost({ from, settings: settings(), now: late })).toMatchObject({
      side: 'from',
      code: 'SWAP_CUTOFF',
    });
  });
});

describe('checkOwnSide: the pre-check of the member own side', () => {
  const night = (date: string): Shift => ({
    ...shiftOn(date, 'night'),
    assignedMemberIds: [OTHER.id],
  });

  it('passes a take the member can make, and waits for an admin when the org asks', () => {
    const self = free(MEMBER);
    const input = { self, gives: null, takes: night('2026-12-08'), takesFrom: OTHER.id, now: NOW };
    expect(checkOwnSide({ ...input, settings: settings() })).toEqual({
      ok: true,
      needsAdmin: false,
    });
    expect(checkOwnSide({ ...input, settings: settings({ approval: 'admin' }) })).toEqual({
      ok: true,
      needsAdmin: true,
    });
  });

  it('refuses a take that breaks a rule, the window, or one of the member own shifts', () => {
    const busy = free(MEMBER, [shiftOn('2026-12-09', 'night')]);
    const takes = night('2026-12-08');
    const base = { gives: null, takes, takesFrom: OTHER.id, settings: settings(), now: NOW };
    expect(checkOwnSide({ ...base, self: busy })).toMatchObject({
      ok: false,
      side: 'to',
      code: 'CONSECUTIVE',
    });
    expect(checkOwnSide({ ...base, self: free(MEMBER), now: takes.startsAt - HOUR })).toMatchObject(
      { code: 'SWAP_CUTOFF' },
    );
    expect(checkOwnSide({ ...base, self: free(MEMBER), takesFrom: MEMBER.id })).toMatchObject({
      code: 'ALREADY_MINE',
    });
  });

  it('checks an exchange from the proposer side, the handed-over shift no longer counting', () => {
    const mine = giver(MEMBER, [shiftOn('2026-12-09', 'night')]);
    const input = {
      self: mine,
      gives: mine.gives,
      takes: night('2026-12-08'),
      takesFrom: OTHER.id,
      now: NOW,
    };
    expect(checkOwnSide({ ...input, settings: settings() })).toEqual({
      ok: true,
      needsAdmin: false,
    });
    const minimum: RuleSet = { ...LOOSE, total: { min: 2, max: null } };
    const lonely = giver(MEMBER, [shiftOn('2026-12-09', 'night'), shiftOn('2026-12-12', 'day')]);
    const swapForDay = { ...input, self: lonely, gives: lonely.gives, takes: night('2026-12-08') };
    // The count stays the same, so the minimum is not hurt.
    expect(checkOwnSide({ ...swapForDay, settings: settings({ rules: minimum }) })).toMatchObject({
      ok: true,
    });
  });
});

describe('minimumDropped', () => {
  it('counts a minimum already missed that would be missed further', () => {
    const one = giver(MEMBER, [shiftOn('2026-12-08', 'evening')]);
    // One of two held: total already one short; giving it away makes two short.
    expect(minimumDropped(one, TEMPLATE, one.gives, null)).toBe('total');
    expect(minimumDropped(one, TEMPLATE, one.gives, shiftOn('2026-12-09', 'night'))).toBeNull();
  });
});

describe('checkAssignment for one side of a swap', () => {
  it('skips the picking window and the stage cap, but not a started shift', () => {
    const shift = shiftOn('2026-12-08', 'day');
    const base = {
      rules: LOOSE,
      override: null,
      member: MEMBER,
      held: [held(shiftOn('2026-12-10', 'day'))],
      adjacent: [],
      otherOrgs: [],
      actor: 'swap' as const,
      picking: { open: false, reason: 'closed', at: null } as const,
    };
    expect(checkAssignment({ ...base, shift, now: NOW })).toEqual({ ok: true, warnings: [] });
    expect(
      checkAssignment({
        ...base,
        shift,
        now: NOW,
        picking: { open: true, stageId: 'stage-1', cap: 1 },
      }),
    ).toEqual({ ok: true, warnings: [] });
    expect(checkAssignment({ ...base, shift, now: shift.startsAt })).toMatchObject({
      code: 'SHIFT_STARTED',
    });
  });
});
