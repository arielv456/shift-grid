// Where an admin goes from a member screen while no period is open. Pure, so it is tested
// without Firebase: `null` periods means the list could not be read.
import type { Period } from '@shift-grid/rules';

type PeriodItem = { id: string; data: Pick<Period, 'status' | 'name'> };

export type AdminNextStep =
  | { kind: 'first'; to: string }
  | { kind: 'draft'; to: string; periodName: string }
  | { kind: 'list'; to: string };

/** No period at all → the first-period guide; a draft waiting → its editor; otherwise the periods list. */
export function adminNextStep(
  orgBase: string,
  periods: readonly PeriodItem[] | null,
): AdminNextStep {
  const list = `${orgBase}/admin/periods`;
  if (periods === null) return { kind: 'list', to: list };
  if (periods.length === 0) return { kind: 'first', to: `${list}/start` };
  const draft = periods.find((item) => item.data.status === 'draft');
  if (draft) return { kind: 'draft', to: `${list}/${draft.id}`, periodName: draft.data.name };
  return { kind: 'list', to: list };
}
