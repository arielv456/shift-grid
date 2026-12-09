// Push test page (staging and local only, not a designed screen): enable push on this device and ask the
// server for a test notification after a delay, so the app can be closed first.
// Members use the real permission prompt and the notification settings instead.
import { Alert, Center, Stack, Text, Title } from '@mantine/core';
import { httpsCallable } from 'firebase/functions';
import { useState, type ReactNode } from 'react';
import { Button, ButtonLink } from '../components/Button.tsx';
import { functions } from '../firebase.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { currentPushSupport, enablePush } from '../push/enable-push.ts';

const DELAY_SECONDS = 30;
type Status = 'idle' | 'enabling' | 'scheduled' | 'denied' | 'failed' | 'sendFailed';
const PROBLEM: Partial<Record<Status, MessageKey>> = {
  denied: 'spike.push.denied',
  failed: 'spike.push.failed',
  sendFailed: 'spike.push.sendFailed',
};
const sendTestPush = httpsCallable<
  { installationId: string; delaySeconds: number },
  { ok: boolean }
>(functions, 'spikeSendTestPush');

/** Turns push on, then asks the server for a test notification after the delay. */
async function runTest(setStatus: (status: Status) => void): Promise<void> {
  setStatus('enabling');
  const result = await enablePush();
  if (!result.ok) {
    setStatus(result.code === 'DENIED' ? 'denied' : 'failed');
    return;
  }
  setStatus('scheduled');
  // The call returns only after the delay; the user may have closed the app by then.
  if (!(await sendAfterDelay(result.installationId))) setStatus('sendFailed');
}

const sendAfterDelay = (installationId: string): Promise<boolean> =>
  sendTestPush({ installationId, delaySeconds: DELAY_SECONDS })
    .then((response) => response.data.ok)
    .catch(() => false);

export function PushSpike(): React.JSX.Element {
  const [support] = useState(currentPushSupport);
  const [status, setStatus] = useState<Status>('idle');
  const enable = (): void => {
    void runTest(setStatus);
  };
  return (
    <SpikePage>
      {support !== 'ready' && <Alert role="status">{t(`spike.push.${support}`)}</Alert>}
      <StatusAlert status={status} />
      {support === 'ready' && <EnableButton status={status} onClick={enable} />}
    </SpikePage>
  );
}

function SpikePage({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Center component="main" mih="100dvh" p="md">
      <Stack maw={420} w="100%" gap="md">
        <Title order={1}>{t('spike.push.title')}</Title>
        <Text>{t('spike.push.intro')}</Text>
        {children}
        <ButtonLink to="/" fullWidth>
          {t('spike.push.back')}
        </ButtonLink>
      </Stack>
    </Center>
  );
}

function StatusAlert({ status }: { status: Status }): React.JSX.Element | null {
  const problem = PROBLEM[status];
  if (problem) {
    return (
      <Alert color="red" role="alert">
        {t(problem)}
      </Alert>
    );
  }
  return status === 'scheduled' ? (
    <Alert color="green" role="status">
      {t('spike.push.scheduled', { seconds: DELAY_SECONDS })}
    </Alert>
  ) : null;
}

function EnableButton(props: { status: Status; onClick: () => void }): React.JSX.Element {
  const isEnabling = props.status === 'enabling';
  return (
    <Button fullWidth disabled={isEnabling} onClick={props.onClick}>
      {isEnabling ? t('spike.push.enabling') : t('spike.push.enable')}
    </Button>
  );
}
