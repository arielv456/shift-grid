// The parts every step of the first-period guide shares: its title and explanation on top, and
// its buttons at the bottom — "continue" as the main button, "back" as the quiet one. The last step has a
// second way to finish, "save as draft", between them.
import { Button } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import styles from './guide.module.css';
import { ErrorLine } from '../../api/ErrorLine.tsx';

export function StepHead({ title, text }: { title: string; text: string }): React.JSX.Element {
  return (
    <>
      <h2 className={styles.stepTitle}>{title}</h2>
      <p className={shared.muted}>{text}</p>
    </>
  );
}

type FooterProps = {
  nextLabel?: string;
  onNext: () => void;
  isDisabled?: boolean;
  /** The main button's save is on its way. */
  isBusy?: boolean;
  /** Another way to finish, shown as a quiet button under the main one. */
  secondary?: { label: string; onClick: () => void; isBusy: boolean };
  onBack: (() => void) | null;
  errorCode?: string | null;
};

const busyText = (isBusy: boolean, label: string): string => (isBusy ? t('state.saving') : label);

export function StepFooter(props: FooterProps): React.JSX.Element {
  const { nextLabel, onNext, isDisabled = false, isBusy = false, secondary, onBack } = props;
  const isAnyBusy = isBusy || secondary?.isBusy === true;
  const isOff = isDisabled || isAnyBusy;
  return (
    <>
      <ErrorLine code={props.errorCode} />
      <div className={styles.footer}>
        <NextButton label={nextLabel} isBusy={isBusy} isDisabled={isOff} onNext={onNext} />
        {secondary && <SecondaryButton {...secondary} isDisabled={isOff} />}
        {onBack && <BackButton isDisabled={isAnyBusy} onBack={onBack} />}
      </div>
    </>
  );
}

type NextProps = {
  label: string | undefined;
  isBusy: boolean;
  isDisabled: boolean;
  onNext: () => void;
};

function NextButton({ label, isBusy, isDisabled, onNext }: NextProps) {
  return (
    <Button fullWidth disabled={isDisabled} busy={isBusy} onClick={onNext}>
      {busyText(isBusy, label ?? t('guide.next'))}
    </Button>
  );
}

type SecondaryProps = NonNullable<FooterProps['secondary']> & { isDisabled: boolean };

function SecondaryButton({ label, onClick, isBusy, isDisabled }: SecondaryProps) {
  return (
    <Button variant="quiet" fullWidth disabled={isDisabled} busy={isBusy} onClick={onClick}>
      {busyText(isBusy, label)}
    </Button>
  );
}

function BackButton({ isDisabled, onBack }: { isDisabled: boolean; onBack: () => void }) {
  return (
    <Button variant="quiet" fullWidth disabled={isDisabled} onClick={onBack}>
      {t('action.back')}
    </Button>
  );
}
