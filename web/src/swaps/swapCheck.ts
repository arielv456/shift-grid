// What the swap screens compute in the browser: the member as the rules engine reads them, the
// pre-check of the member's own side (the other side's state is not theirs to read,; the server checks
// both again), the other member's name as the shift shows it, and a refusal in words.
import {
  checkGiveawayPost,
  checkOwnSide,
  engineMember,
  type Org,
  type ShiftDoc,
  type SwapDoc,
  type SwapGiver,
  type SwapMember,
  type SwapSettings,
  type SwapVerdict,
} from '@shift-grid/rules';
import { errorText } from '../api/errors.ts';
import { shiftFor } from '../data/engine.ts';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { reasonText, type Refusal } from '../member/reasons.ts';
import { shortLine } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';

function selfOf(data: MemberPeriodData, memberId: string): SwapMember {
  return {
    member: engineMember(memberId, data.secret),
    override: data.override,
    held: data.held,
    adjacent: data.adjacent,
  };
}

const settingsOf = (org: Org, data: MemberPeriodData): SwapSettings => ({
  rules: data.period.rules,
  cutoffHours: org.settings.swapCutoffHours,
  belowMin: org.settings.giveawayBelowMin,
  approval: org.settings.swapApproval,
});

export const shiftById = (data: MemberPeriodData, id: string): Item<ShiftDoc> | undefined =>
  data.shifts.find((item) => item.id === id);

export type OwnSideInput = {
  data: MemberPeriodData;
  org: Org;
  memberId: string;
  gives: Item<ShiftDoc> | null;
  takes: Item<ShiftDoc>;
  takesFrom: string;
  now: number;
};

/** The member's own side of taking `takes` from `takesFrom`, handing `gives` over if any. */
export function ownSide(input: OwnSideInput): SwapVerdict {
  const { data, org, memberId, gives, takes, takesFrom, now } = input;
  return checkOwnSide({
    self: selfOf(data, memberId),
    gives: gives ? shiftFor(gives, data.posts) : null,
    takes: shiftFor(takes, data.posts),
    takesFrom,
    settings: settingsOf(org, data),
    now,
  });
}

/** Posting the member's own shift as a giveaway: the window and their own minimums. */
export function giveawayVerdict(
  data: MemberPeriodData,
  org: Org,
  memberId: string,
  item: Item<ShiftDoc>,
  now: number,
): SwapVerdict {
  const from: SwapGiver = { ...selfOf(data, memberId), gives: shiftFor(item, data.posts) };
  return checkGiveawayPost({ from, settings: settingsOf(org, data), now });
}

/** A member's name as the shift shows it; empty when they are no longer on it. */
export function nameOn(data: MemberPeriodData, shiftId: string, memberId: string | null): string {
  const shift = shiftById(data, shiftId);
  return shift?.data.assignments.find((item) => item.memberId === memberId)?.displayName ?? '';
}

/** A party's name from either shift of the swap: once an exchange is done, each side holds the other's. */
export function partyName(data: MemberPeriodData, swap: SwapDoc, memberId: string | null): string {
  const shiftIds = [swap.from.shiftId, swap.to?.shiftId].filter((id) => id !== undefined);
  return shiftIds.map((id) => nameOn(data, id, memberId)).find(Boolean) ?? '';
}

/** The swap's shifts on one line: the given one, and the one handed back in an exchange. */
export function swapLine(swap: SwapDoc, data: MemberPeriodData): string {
  const given = shiftById(data, swap.from.shiftId);
  const other = swap.to ? shiftById(data, swap.to.shiftId) : undefined;
  return [given, other]
    .filter((entry) => entry !== undefined)
    .map((entry) => shortLine(entry.data, data))
    .join(' ⇄ ');
}

/** A failed answer in words: a rule refusal with its rule, or the sentence for any other code. */
export function answerError(
  answer: { code: string; side?: 'from' | 'to'; ruleId?: string; params?: Record<string, unknown> },
  data: MemberPeriodData,
  timeZone: string,
): string {
  // OTHER_SIDE carries no rule: the other member's state is not the caller's to read.
  if (answer.side === undefined || answer.code === 'OTHER_SIDE') return errorText(answer.code);
  const refusal: Refusal = {
    code: answer.code,
    ruleId: answer.ruleId,
    params: (answer.params ?? {}) as Refusal['params'],
  };
  return refusalText(refusal, data, timeZone).text;
}

/** A refusal in words, short (a chip) and long (a sentence), with the swap codes the board lacks. */
export function refusalText(
  refusal: Refusal,
  data: MemberPeriodData,
  timeZone: string,
): { chip: string; text: string } {
  if (refusal.code === 'SWAP_CUTOFF') {
    const hours = typeof refusal.params.hours === 'number' ? refusal.params.hours : 0;
    return { chip: t('swaps.reason.cutoff', { hours }), text: t('swaps.cutoff', { hours }) };
  }
  if (refusal.code === 'BELOW_MIN') {
    return { chip: t('swaps.reason.belowMin'), text: t('swaps.belowMin') };
  }
  const text = reasonText(refusal, data, timeZone);
  return { chip: text.chip, text: text.text };
}
