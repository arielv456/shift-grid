// "Save", which reads "saving" while the save runs: the same in every form and sheet.
import { t } from '../i18n/index.ts';
import { Button } from './Button.tsx';

export const saveLabel = (isBusy: boolean): string =>
  isBusy ? t('state.saving') : t('action.save');

type SaveButtonProps = { isBusy: boolean; onClick: () => void };

export function SaveButton({ isBusy, onClick }: SaveButtonProps): React.JSX.Element {
  return (
    <Button busy={isBusy} onClick={onClick}>
      {saveLabel(isBusy)}
    </Button>
  );
}
