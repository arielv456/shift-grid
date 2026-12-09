// Swaps: the checks for an exchange and a giveaway, on the state after the
// swap. The same functions answer in the browser (the pre-check before sending), on the server
// (accept, take) and when an admin approves (every check runs again).
import { checkAssignment, failureOf, type CheckCode, type CheckInput } from './check.ts';
import { effectiveRules, memberStatus } from './limits.ts';
import { hoursBetween, type Instant } from './time/zone.ts';
import type { HeldShift, Member, Override, RuleSet, Shift, ShiftTime } from './types.ts';

const HOUR_MS = 3_600_000;

/** A member on one side of a swap, with what the check needs about them. */
export type SwapMember = {
  member: Member;
  override: Override | null;
  /** The member's shifts in this period, including the one they hand over. */
  held: HeldShift[];
  /** Their shifts in the previous and next period. */
  adjacent: ShiftTime[];
};

/** A member who hands a shift over: the shift as stored, its assigned members including them. */
export type SwapGiver = SwapMember & { gives: Shift };

export type SwapSettings = {
  rules: RuleSet;
  /** `swapCutoffHours`: allowed until this long before the earlier shift. */
  cutoffHours: number;
  /** `giveawayBelowMin`: what happens when a side ends up missing more of a minimum. */
  belowMin: 'block' | 'allow' | 'admin';
  /** `swapApproval`: every completed swap waits for an admin when set to `admin`. */
  approval: 'auto' | 'admin';
};

export type SwapCode = CheckCode | 'SWAP_CUTOFF' | 'BELOW_MIN';
export type SwapSide = 'from' | 'to';
export type SwapVerdict =
  | { ok: true; needsAdmin: boolean }
  | {
      ok: false;
      side: SwapSide;
      code: SwapCode;
      ruleId?: string;
      params: Record<string, string | number | null>;
    };

const refuse = (
  side: SwapSide,
  code: SwapCode,
  params: Record<string, string | number | null> = {},
  ruleId?: string,
): SwapVerdict =>
  ruleId === undefined
    ? { ok: false, side, code, params }
    : { ok: false, side, code, ruleId, params };

/** The moment a swap of these shifts stops being possible, and an unanswered offer expires. */
export function swapExpiresAt(startsAts: readonly Instant[], cutoffHours: number): Instant {
  return Math.min(...startsAts) - cutoffHours * HOUR_MS;
}

/** The window: until `cutoffHours` before the earlier of the shifts; a started shift says so. */
export function swapWindowBlock(
  startsAts: readonly Instant[],
  cutoffHours: number,
  now: Instant,
): { code: 'SHIFT_STARTED' | 'SWAP_CUTOFF'; params: { hours: number } } | null {
  const earliest = Math.min(...startsAts);
  if (earliest <= now) return { code: 'SHIFT_STARTED', params: { hours: cutoffHours } };
  if (hoursBetween(now, earliest) < cutoffHours) {
    return { code: 'SWAP_CUTOFF', params: { hours: cutoffHours } };
  }
  return null;
}

const heldOf = (shift: Shift): HeldShift => {
  const { id, startsAt, endsAt, date, categoryIds } = shift;
  // A shift that came by a swap belongs to no stage, so it never counts toward a stage cap.
  return { id, startsAt, endsAt, date, categoryIds, stageId: null };
};

/** The member's shifts once they hand `gives` over (and take `takes`, if any). */
function heldAfter(side: SwapMember, gives: Shift | null, takes: Shift | null): HeldShift[] {
  const kept = side.held.filter((shift) => shift.id !== gives?.id);
  return takes === null ? kept : [...kept, heldOf(takes)];
}

/**
 * The first effective minimum the member would miss by more than before, or null. A member who already
 * misses a minimum and would miss it further counts too: the giveaway is what makes it worse.
 */
export function minimumDropped(
  side: SwapMember,
  rules: RuleSet,
  gives: Shift | null,
  takes: Shift | null,
): string | null {
  const effective = effectiveRules(rules, side.override);
  const deficits = (held: HeldShift[]) =>
    new Map(memberStatus(effective, held).missing.map((item) => [item.ruleId, item.deficit]));
  const before = deficits(side.held);
  for (const [ruleId, deficit] of deficits(heldAfter(side, gives, takes))) {
    if (deficit > (before.get(ruleId) ?? 0)) return ruleId;
  }
  return null;
}

type Refusal = Omit<Extract<SwapVerdict, { ok: false }>, 'side' | 'ok'>;

/** A swap is checked outside any picking window, within one org. */
const AS_SWAP: Pick<CheckInput, 'otherOrgs' | 'actor' | 'picking'> = {
  otherOrgs: [],
  actor: 'swap',
  picking: { open: false, reason: 'closed', at: null },
};

/** For one member taking `takes`, as if they no longer held `gives` (checks 1 and 7 don't apply). */
function takeBlock(
  side: SwapMember,
  gives: Shift | null,
  takes: Shift,
  settings: SwapSettings,
  now: Instant,
): Refusal | null {
  const { override, member, adjacent } = side;
  const held = heldAfter(side, gives, null);
  const check = { ...AS_SWAP, rules: settings.rules, override, member, held, adjacent, now };
  const result = checkAssignment({ ...check, shift: takes });
  if (result.ok || result.code === 'OTHER_ORG_OVERLAP') return null;
  const { code, params, ruleId } = result;
  return failureOf({ code, params, ruleId });
}

/** The shift as the taker will find it: the giver no longer on it. */
const without = (shift: Shift, memberId: string): Shift => ({
  ...shift,
  assignedMemberIds: shift.assignedMemberIds.filter((id) => id !== memberId),
});

type MinimumCheck = { side: SwapSide; ruleId: string | null };

/** `giveawayBelowMin` for the sides that hand a shift over; null means "no minimum is hurt". */
function belowMinVerdict(
  settings: SwapSettings,
  checks: MinimumCheck[],
): SwapVerdict | 'admin' | null {
  const hurt = checks.find((check) => check.ruleId !== null);
  if (hurt === undefined || settings.belowMin === 'allow') return null;
  if (settings.belowMin === 'admin') return 'admin';
  return refuse(hurt.side, 'BELOW_MIN', {}, hurt.ruleId ?? undefined);
}

/** The verdict once passed: refused by `giveawayBelowMin: block`, else ok, maybe waiting for an admin. */
function approvalVerdict(settings: SwapSettings, checks: MinimumCheck[]): SwapVerdict {
  const below = belowMinVerdict(settings, checks);
  if (below !== null && below !== 'admin') return below;
  return { ok: true, needsAdmin: below === 'admin' || settings.approval === 'admin' };
}

function windowRefusal(
  side: SwapSide,
  startsAts: Instant[],
  settings: SwapSettings,
  now: Instant,
): SwapVerdict | null {
  const window = swapWindowBlock(startsAts, settings.cutoffHours, now);
  return window ? refuse(side, window.code, window.params) : null;
}

export type ExchangeInput = {
  from: SwapGiver;
  to: SwapGiver;
  settings: SwapSettings;
  now: Instant;
};

/** Each side of an exchange as it would be afterwards: first, then the minimums. */
function exchangeSides({ from, to, settings, now }: ExchangeInput): SwapVerdict {
  const fromTakes = without(to.gives, to.member.id);
  const toTakes = without(from.gives, from.member.id);
  const fromBlock = takeBlock(from, from.gives, fromTakes, settings, now);
  if (fromBlock) return { ok: false, side: 'from', ...fromBlock };
  const toBlock = takeBlock(to, to.gives, toTakes, settings, now);
  if (toBlock) return { ok: false, side: 'to', ...toBlock };
  return approvalVerdict(settings, [
    { side: 'from', ruleId: minimumDropped(from, settings.rules, from.gives, fromTakes) },
    { side: 'to', ruleId: minimumDropped(to, settings.rules, to.gives, toTakes) },
  ]);
}

/**
 * Exchange: A (`from`) gives their shift for B's (`to`). Each side is checked as it would be after
 * the exchange. `ok` says whether it waits for an admin (`swapApproval`, or `giveawayBelowMin: admin`).
 */
export function checkExchange(input: ExchangeInput): SwapVerdict {
  const { from, to, settings, now } = input;
  const window = windowRefusal('from', [from.gives.startsAt, to.gives.startsAt], settings, now);
  if (window) return window;
  if (from.member.id === to.member.id || from.gives.id === to.gives.id) {
    return refuse('to', 'ALREADY_MINE');
  }
  return exchangeSides(input);
}

export type GiveawayPostInput = { from: SwapGiver; settings: SwapSettings; now: Instant };

const giverMinimum = (from: SwapGiver, settings: SwapSettings): MinimumCheck => ({
  side: 'from',
  ruleId: minimumDropped(from, settings.rules, from.gives, null),
});

/**
 * Posting a giveaway: allowed inside the window unless it leaves the giver missing more of a minimum
 * and the org says `block`. `needsAdmin` here means the take will wait for an admin.
 */
export function checkGiveawayPost({ from, settings, now }: GiveawayPostInput): SwapVerdict {
  return (
    windowRefusal('from', [from.gives.startsAt], settings, now) ??
    approvalVerdict(settings, [giverMinimum(from, settings)])
  );
}

export type OwnSideInput = {
  self: SwapMember;
  gives: Shift | null;
  takes: Shift;
  takesFrom: string;
  settings: SwapSettings;
  now: Instant;
};

/** The member's own side once the window and ownership passed: for the take, then their minimums. */
function ownSideVerdict(input: OwnSideInput, side: SwapSide): SwapVerdict {
  const { self, gives, takes, takesFrom, settings, now } = input;
  const taken = without(takes, takesFrom);
  const block = takeBlock(self, gives, taken, settings, now);
  if (block) return { ok: false, side, ...block };
  const checks = gives
    ? [{ side, ruleId: minimumDropped(self, settings.rules, gives, taken) }]
    : [];
  return approvalVerdict(settings, checks);
}

/**
 * The browser's pre-check of the member's own side: the window, for taking `takes` from
 * `takesFrom` once `gives` (if any) is handed over, and the member's own minimums. The other side's state
 * is not the member's to read; the server checks both sides again. `side` is `from` for the one who
 * proposes an exchange, `to` for the one who takes.
 */
export function checkOwnSide(input: OwnSideInput): SwapVerdict {
  const { self, gives, takes, takesFrom, settings, now } = input;
  const side: SwapSide = gives ? 'from' : 'to';
  const starts = gives ? [gives.startsAt, takes.startsAt] : [takes.startsAt];
  const window = windowRefusal(side, starts, settings, now);
  if (window) return window;
  if (takesFrom === self.member.id) return refuse(side, 'ALREADY_MINE');
  return ownSideVerdict(input, side);
}

export type GiveawayTakeInput = {
  from: SwapGiver;
  taker: SwapMember;
  settings: SwapSettings;
  now: Instant;
};

/** Taking a giveaway: for the taker, and the giver's minimums checked again as they are now. */
export function checkGiveawayTake(input: GiveawayTakeInput): SwapVerdict {
  const { from, taker, settings, now } = input;
  const window = windowRefusal('to', [from.gives.startsAt], settings, now);
  if (window) return window;
  if (taker.member.id === from.member.id) return refuse('to', 'ALREADY_MINE');
  const block = takeBlock(taker, null, without(from.gives, from.member.id), settings, now);
  if (block) return { ok: false, side: 'to', ...block };
  return approvalVerdict(settings, [giverMinimum(from, settings)]);
}
