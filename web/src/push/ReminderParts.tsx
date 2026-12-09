// The parts home's reminders banner and the profile's device row share: the install
// steps, and the buttons that open them or turn reminders on.
import { Button } from '../components/Button.tsx';
import { Sheet } from '../components/Sheet.tsx';
import type { Opening } from '../components/useOpen.ts';
import { t } from '../i18n/index.ts';

export function HowToInstallButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <Button variant="compactPrimary" onClick={onClick}>
      {t('reminders.howTo')}
    </Button>
  );
}

type EnableProps = { isBusy: boolean; onClick: () => void };

export function EnableRemindersButton({ isBusy, onClick }: EnableProps): React.JSX.Element {
  return (
    <Button variant="compactPrimary" disabled={isBusy} onClick={onClick}>
      {isBusy ? t('state.saving') : t('reminders.enable')}
    </Button>
  );
}

type HowToProps = { opening: Opening; isBlocked?: boolean };

/** The install steps, or with `isBlocked` how to allow notifications the browser was told to block. */
export function HowToInstallSheet({ opening, isBlocked = false }: HowToProps): React.JSX.Element {
  return (
    <Sheet
      opened={opening.isOpen}
      onClose={opening.close}
      title={t(isBlocked ? 'reminders.allowTitle' : 'reminders.installTitle')}
      text={t(isBlocked ? 'reminders.allowSteps' : 'reminders.installSteps')}
      primary={{ label: t('reminders.gotIt'), onClick: opening.close }}
    />
  );
}

export function HowToAllowButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <Button variant="compactPrimary" onClick={onClick}>
      {t('reminders.howToAllow')}
    </Button>
  );
}
