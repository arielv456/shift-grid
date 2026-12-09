// Turning on reminders for this device from the profile, on a computer as on a phone (home's
// banner is phone only). The permission prompt appears only after the tap. The row says what the device can
// do: turn reminders on, they are on, they are blocked, or why push is unavailable here and what to do.
// A granted permission belongs to the browser, not to the person signed in (sign-out unregisters the
// device), so "on" is shown only after this device is registered again for the current user.
import { useEffect, useState } from 'react';
import { InlineError } from '../../components/States.tsx';
import { useOpen, type Opening } from '../../components/useOpen.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { currentPushSupport, turnOnThisDevice } from '../../push/enable-push.ts';
import type { PushSupport } from '../../push/push-support.ts';
import {
  EnableRemindersButton,
  HowToAllowButton,
  HowToInstallButton,
  HowToInstallSheet,
} from '../../push/ReminderParts.tsx';
import styles from '../org.module.css';
import profile from './profile.module.css';
import { TestPushRow } from './TestPushRow.tsx';

type Blocked = Exclude<PushSupport, 'ready'>;
type State = 'checking' | 'enable' | 'on' | 'denied' | Blocked;

function stateNow(): State {
  const support = currentPushSupport();
  if (support !== 'ready') return support;
  if (Notification.permission === 'granted') return 'checking';
  return Notification.permission === 'denied' ? 'denied' : 'enable';
}

// Each reason push is unavailable says what to do about it.
const TEXT: Record<Exclude<State, 'enable'>, MessageKey> = {
  checking: 'state.loading',
  on: 'profile.device.on',
  denied: 'profile.device.denied',
  needsInstall: 'reminders.installText',
  oldIos: 'profile.device.oldIos',
  missingKey: 'profile.device.missingKey',
  unsupported: 'profile.device.unsupported',
};

export function DevicePush(): React.JSX.Element {
  const [state, setState] = useDeviceState();
  const howTo = useOpen();
  const turning = useTurnOn(setState);
  return (
    <div className={profile.group}>
      <DeviceText state={state} />
      <DeviceAction state={state} turning={turning} howTo={howTo} />
      <DeviceTest state={state} setState={setState} />
      {turning.hasFailed && <InlineError>{t('reminders.failed')}</InlineError>}
      <HowToInstallSheet opening={howTo} isBlocked={state === 'denied'} />
    </div>
  );
}

type DeviceTestProps = { state: State; setState: (state: State) => void };

/** Once reminders are on here, a test notification can be sent to this device. */
function DeviceTest({ state, setState }: DeviceTestProps): React.JSX.Element | null {
  if (state !== 'on') return null;
  return (
    <TestPushRow
      onGone={() => {
        setState('enable');
      }}
    />
  );
}

function useDeviceState() {
  const [state, setState] = useState<State>(stateNow);
  useRegisterAgain(setState);
  useRecheckOnReturn(state, setState);
  return [state, setState] as const;
}

/** Back from the phone's settings, a permission allowed there turns reminders on with no reload. */
function useRecheckOnReturn(state: State, setState: (state: State) => void): void {
  useEffect(() => {
    if (state !== 'denied') return;
    const recheck = (): void => {
      if (document.visibilityState === 'visible') settleAfterChange(setState);
    };
    document.addEventListener('visibilitychange', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [state, setState]);
}

function settleAfterChange(setState: (state: State) => void): void {
  const now = stateNow();
  setState(now);
  if (now !== 'checking') return;
  void turnOnThisDevice('reuse').then((outcome) => {
    setState(outcome === 'on' ? 'on' : 'enable');
  });
}

/** Permission already given: no prompt appears, so registering again needs no tap. */
function useRegisterAgain(setState: (state: State) => void): void {
  useEffect(() => {
    if (stateNow() !== 'checking') return;
    let isCurrent = true;
    void turnOnThisDevice('reuse').then((outcome) => {
      if (isCurrent) setState(outcome === 'on' ? 'on' : 'enable');
    });
    return () => {
      isCurrent = false;
    };
  }, [setState]);
}

function useTurnOn(setState: (state: State) => void) {
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const enable = (): void => {
    setIsBusy(true);
    setHasFailed(false);
    // A tap starts over with FCM, which repairs a device FCM has forgotten.
    void turnOnThisDevice('fresh').then((outcome) => {
      setIsBusy(false);
      if (outcome === 'failed') setHasFailed(true);
      else setState(outcome);
    });
  };
  return { isBusy, hasFailed, enable };
}

function DeviceText({ state }: { state: State }): React.JSX.Element {
  return (
    <span className={profile.groupText}>
      <span className={profile.groupTitle}>{t('profile.device.title')}</span>
      <span className={styles.muted}>
        {state === 'enable' ? t('reminders.enableText') : t(TEXT[state])}
      </span>
    </span>
  );
}

type DeviceActionProps = { state: State; turning: ReturnType<typeof useTurnOn>; howTo: Opening };

function DeviceAction({ state, turning, howTo }: DeviceActionProps): React.JSX.Element | null {
  const button = {
    enable: <EnableRemindersButton isBusy={turning.isBusy} onClick={turning.enable} />,
    needsInstall: <HowToInstallButton onClick={howTo.open} />,
    denied: <HowToAllowButton onClick={howTo.open} />,
  };
  if (state !== 'enable' && state !== 'needsInstall' && state !== 'denied') return null;
  return <div className={profile.channels}>{button[state]}</div>;
}
