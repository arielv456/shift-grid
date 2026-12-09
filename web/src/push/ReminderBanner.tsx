// The reminders banner on home, phone only (design: M02-Home). Not installed → "reminders before every
// shift" with the install steps. Installed and never asked → "turn on reminders": the permission prompt
// appears only after that tap, never by itself, because on iPhone a refusal can't be asked again.
// Hidden for 7 days when closed. Once permission is granted the device is registered again on each visit,
// so a new FCM installation reaches the server.
import { Bell, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { InlineError } from '../components/States.tsx';
import { useOpen, type Opening } from '../components/useOpen.ts';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { registerThisDevice } from './device.ts';
import { currentPushSupport, enablePush, turnOnThisDevice } from './enable-push.ts';
import { EnableRemindersButton, HowToInstallButton, HowToInstallSheet } from './ReminderParts.tsx';
import styles from './push.module.css';

const HIDDEN_AT_KEY = 'sg.remindersBannerHiddenAt';
/** A closed banner comes back after 7 days. */
const SHOW_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;

type Mode = 'install' | 'enable' | null;
type Problem = 'denied' | 'failed' | null;

const isInstalled = (): boolean => window.matchMedia('(display-mode: standalone)').matches;

function hiddenAt(): number {
  try {
    return Number(localStorage.getItem(HIDDEN_AT_KEY) ?? 0);
  } catch {
    return 0;
  }
}

function modeAt(now: number): Mode {
  if (now - hiddenAt() < SHOW_AGAIN_MS) return null;
  if (!isInstalled()) return 'install';
  if (currentPushSupport() !== 'ready') return null;
  return Notification.permission === 'default' ? 'enable' : null;
}

/** Once a page load: an installed app with permission given registers this device again. */
let hasRefreshed = false;

function useRefreshRegistration(): void {
  useEffect(() => {
    if (hasRefreshed || !isInstalled() || currentPushSupport() !== 'ready') return;
    if (Notification.permission !== 'granted') return;
    hasRefreshed = true;
    // Permission is already given, so no prompt appears; a failure is retried on the next visit.
    void enablePush().then((result) =>
      result.ok ? registerThisDevice(result.installationId) : null,
    );
  }, []);
}

type Props = { now: number; onToast: (text: string) => void };

export function ReminderBanner({ now, onToast }: Props): React.JSX.Element | null {
  const { mode, hide, enabled } = useBannerMode(now, onToast);
  const howTo = useOpen();
  const enabling = useEnable(enabled);
  useRefreshRegistration();
  if (mode === null) return null;
  return (
    <div className={styles.mobileOnly}>
      <BannerCard mode={mode} howTo={howTo} enabling={enabling} onHide={hide} />
      <HowToInstallSheet opening={howTo} />
    </div>
  );
}

function storeHiddenAt(now: number): void {
  try {
    localStorage.setItem(HIDDEN_AT_KEY, String(now));
  } catch {
    // Without storage the banner only stays closed for this visit.
  }
}

/** What the banner offers; closing it, or turning reminders on, takes it away. */
function useBannerMode(now: number, onToast: (text: string) => void) {
  const [mode, setMode] = useState<Mode>(() => modeAt(now));
  const hide = (): void => {
    storeHiddenAt(now);
    setMode(null);
  };
  const enabled = (): void => {
    setMode(null);
    onToast(t('reminders.enabled'));
  };
  return { mode, hide, enabled };
}

function useEnable(onEnabled: () => void) {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const enable = (): void => {
    setIsBusy(true);
    setProblem(null);
    void turnOnThisDevice('fresh').then((result) => {
      setIsBusy(false);
      if (result === 'on') onEnabled();
      else setProblem(result);
    });
  };
  return { isBusy, problem, enable };
}

type Enabling = ReturnType<typeof useEnable>;
type BannerProps = {
  mode: NonNullable<Mode>;
  howTo: Opening;
  enabling: Enabling;
  onHide: () => void;
};

function BannerCard({ mode, howTo, enabling, onHide }: BannerProps): React.JSX.Element {
  return (
    <Card tone="soft" as="aside" label={t('reminders.title')}>
      <div className={styles.banner}>
        <span className={styles.icon}>
          <Bell size={SIZE.icon} aria-hidden="true" />
        </span>
        <BannerBody mode={mode} howTo={howTo} enabling={enabling} />
        <IconButton label={t('reminders.hide')} plain onClick={onHide}>
          <X size={SIZE.icon} aria-hidden="true" />
        </IconButton>
      </div>
    </Card>
  );
}

type BodyProps = Omit<BannerProps, 'onHide'>;

function BannerBody({ mode, howTo, enabling }: BodyProps): React.JSX.Element {
  const { problem } = enabling;
  return (
    <div className={styles.body}>
      <strong className={styles.title}>{t('reminders.title')}</strong>
      <p className={styles.text}>
        {mode === 'install' ? t('reminders.installText') : t('reminders.enableText')}
      </p>
      <BannerAction mode={mode} howTo={howTo} enabling={enabling} />
      {problem && <InlineError>{t(`reminders.${problem}`)}</InlineError>}
    </div>
  );
}

/** Not installed: how to install. Installed: turn reminders on, unless the browser was told no. */
function BannerAction({ mode, howTo, enabling }: BodyProps): React.JSX.Element | null {
  if (mode === 'install') return <HowToInstallButton onClick={howTo.open} />;
  if (enabling.problem === 'denied') return null;
  return <EnableRemindersButton isBusy={enabling.isBusy} onClick={enabling.enable} />;
}
