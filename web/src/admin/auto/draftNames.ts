// Names for the auto-assign draft from what the screen reads; a member or shift deleted since the run
// still gets a label.
import type { ShiftDoc } from '@shift-grid/rules';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { shiftLine } from '../shiftLine.ts';
import type { AutoDraftData } from './useAutoDraft.ts';

export type DraftNames = {
  member: (memberId: string) => string;
  category: (categoryId: string) => string;
  shift: (shiftId: string) => ShiftDoc | null;
};

export function namesOf(data: AutoDraftData): DraftNames {
  const shifts = new Map(data.shifts.map((item) => [item.id, item.data]));
  return {
    member: (memberId) =>
      data.members.find((item) => item.id === memberId)?.data.displayName ??
      t('autoDraft.unknownMember'),
    category: (categoryId) => nameOf(data.categories, categoryId),
    shift: (shiftId) => shifts.get(shiftId) ?? null,
  };
}

/** The day first, as the design's rows: "Wednesday 9.12 · evening 14:00–22:00 · gate". */
export const draftShiftLine = (shift: ShiftDoc | null, data: AutoDraftData): string =>
  shift === null ? t('autoDraft.removedShift') : shiftLine(shift, data);
