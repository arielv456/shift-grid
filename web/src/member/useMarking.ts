// What the preferences screen marks: the shifts the member can mark, their marks as they are saved,
// and the warning when too many are marked "cannot" (it warns, never blocks). A mark that was not saved
// goes back, and the toast says which shift and why.
import { effectiveRules, type PreferencesDoc, type ShiftDoc } from '@shift-grid/rules';
import { errorText } from '../api/errors.ts';
import type { Item } from '../data/useFirestore.ts';
import { useNow } from '../data/useNow.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { cannotShortfall, markableShifts, type Shortfall } from './preferences.ts';
import { shiftText } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { usePreferenceSaver, type PreferenceSaver } from './usePreferences.ts';

export type Marking = {
  items: Item<ShiftDoc>[];
  saver: PreferenceSaver;
  shortfall: Shortfall | null;
};

/** Why a mark was not saved, in words: the stage closed, or the general reason for the code. */
function failureReason(code: string): string {
  return code === 'PERIOD_CLOSED' ? t('preferences.closedError') : errorText(code);
}

function failedText(
  data: MemberPeriodData,
  items: Item<ShiftDoc>[],
  shiftId: string,
  code: string,
) {
  const shift = items.find((item) => item.id === shiftId);
  const reason = failureReason(code);
  if (!shift) return reason;
  const text = shiftText(shift.data, data);
  return t('preferences.failed', { shift: `${text.day} ${text.title}`, reason });
}

type ShortfallBase = Omit<
  Parameters<typeof cannotShortfall>[0],
  'effective' | 'restrictedCategoryIds'
>;

const shortfallOf = (data: MemberPeriodData, base: ShortfallBase): Shortfall | null =>
  cannotShortfall({
    ...base,
    effective: effectiveRules(data.period.rules, data.override),
    restrictedCategoryIds: data.secret?.restrictionCategoryIds ?? [],
  });

type Doc = PreferencesDoc | null;

type OnToast = (text: string) => void;

export function useMarking(data: MemberPeriodData, doc: Doc, onToast: OnToast): Marking {
  const { memberId } = useOrg().membership;
  const now = useNow();
  const items = markableShifts(data);
  const saver = usePreferenceSaver(data.periodId, doc, (shiftId, code) => {
    onToast(failedText(data, items, shiftId, code));
  });
  const shortfall = shortfallOf(data, { items, markOf: saver.markOf, memberId, now });
  return { items, saver, shortfall };
}
