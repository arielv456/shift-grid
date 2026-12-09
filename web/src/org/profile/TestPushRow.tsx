// "send a test notification" under the device row once reminders are on here. The note under
// the button says what to expect and then what happened; a device the server no longer knows sends the row
// back to "turn reminders on" (`onGone`).
import { errorText } from '../../api/errors.ts';
import { Button } from '../../components/Button.tsx';
import { InlineError } from '../../components/States.tsx';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useTestPush, type TestPushStatus } from '../../push/useTestPush.ts';
import styles from '../org.module.css';
import profile from './profile.module.css';

const NOTE: Partial<Record<string, MessageKey>> = {
  waiting: 'profile.device.testWaiting',
  arrived: 'profile.device.testArrived',
  sent: 'profile.device.testSent',
};

export function TestPushRow({ onGone }: { onGone: () => void }): React.JSX.Element {
  const test = useTestPush(onGone);
  return (
    <>
      <div className={profile.channels}>
        <Button variant="compact" disabled={test.status === 'waiting'} onClick={test.send}>
          {t('profile.device.test')}
        </Button>
      </div>
      <TestPushNote status={test.status} />
    </>
  );
}

function TestPushNote({ status }: { status: TestPushStatus }): React.JSX.Element {
  if (typeof status === 'object') return <InlineError>{errorText(status.code)}</InlineError>;
  if (status === 'failed') return <InlineError>{t('profile.device.testFailed')}</InlineError>;
  const key = NOTE[status];
  return (
    <p role="status" className={styles.muted}>
      {key === undefined ? '' : t(key)}
    </p>
  );
}
