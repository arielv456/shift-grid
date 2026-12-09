// "Propose a swap" from a shift's sheet (M07): opens the swaps screen at step 2 with the shift chosen.
import { ArrowRightLeft } from 'lucide-react';
import { OptionButton } from '../components/OptionButton.tsx';
import { useSheetNavigate } from '../components/useSheetNavigate.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';

export function ProposeSwapOption({ shiftId }: { shiftId: string }): React.JSX.Element {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  const propose = (): void => {
    navigate(`/o/${orgId}/swaps?tab=propose&shift=${shiftId}`);
  };
  return <OptionButton icon={ArrowRightLeft} label={t('shift.proposeSwap')} onClick={propose} />;
}
