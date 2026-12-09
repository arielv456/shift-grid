// How a swap refusal reaches each side.

/** A swap check's refusal as the callable answers it: the code, the side and the rule. */
export type SwapRefusal = {
  ok: false;
  code: string;
  side: 'from' | 'to';
  ruleId?: string;
  params: Record<string, string | number | null>;
};

/** The window codes concern both shifts alike, so either side may hear them. */
const BOTH_SIDES: ReadonlySet<string> = new Set(['SHIFT_STARTED', 'SWAP_CUTOFF']);

/**
 * A member hears the reason for their own side only. The other side's reason would tell them
 * that member's exemptions, debts, limits or qualifications, so it reaches them as `OTHER_SIDE`, with no
 * rule and no values; where the swap is declined, the audit keeps the full reason.
 */
export function refusalFor(verdict: SwapRefusal, callerSide: 'from' | 'to'): SwapRefusal {
  if (verdict.side === callerSide || BOTH_SIDES.has(verdict.code)) return verdict;
  return { ok: false, code: 'OTHER_SIDE', side: verdict.side, params: {} };
}
