// The profile's test notification. The server sends it a few seconds after the tap, so the app can
// be closed first. If the app is still in front, the browser does not show a push by itself (the Firebase
// SDK hands it to the page instead), so the page shows it: the test then looks the same either way.
import { getMessaging, onMessage, type MessagePayload } from 'firebase/messaging';
import { useEffect, useState } from 'react';
import { pushApp } from '../firebase.ts';
import { sendTestPushHere, type TestPushAnswer } from './device.ts';

export type TestPushStatus =
  'idle' | 'waiting' | 'arrived' | 'sent' | 'gone' | 'failed' | { code: string };

export type TestPush = { status: TestPushStatus; send: () => void };

/** `onGone`: the server no longer knows this device, so the row offers to turn reminders on again. */
export function useTestPush(onGone: () => void): TestPush {
  const [status, setStatus] = useState<TestPushStatus>('idle');
  // The push reaches the device a moment after the server's answer, so 'sent' keeps listening too.
  useShowOnArrival(status === 'waiting' || status === 'sent', setStatus);
  const send = (): void => {
    setStatus('waiting');
    void sendTestPushHere().then((answer) => {
      const next = statusOf(answer);
      if (next === 'gone') onGone();
      setStatus((current) => (current === 'arrived' && next === 'sent' ? current : next));
    });
  };
  return { status, send };
}

function statusOf(answer: TestPushAnswer): TestPushStatus {
  if (answer.ok) return 'sent';
  if (answer.code === 'NO_DEVICE') return 'gone';
  return answer.code === 'PUSH_FAILED' ? 'failed' : { code: answer.code };
}

/** While a test is on its way, a push that reaches the open page is shown as the notification it is. */
function useShowOnArrival(isListening: boolean, setStatus: (status: TestPushStatus) => void): void {
  useEffect(() => {
    if (!isListening) return;
    return onMessage(getMessaging(pushApp), (payload) => {
      // The push did reach this device, which is what the test is for, even if showing it fails.
      const arrived = (): void => {
        setStatus('arrived');
      };
      void showNotification(payload).then(arrived, arrived);
    });
  }, [isListening, setStatus]);
}

async function showNotification({ notification }: MessagePayload): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(notification?.title ?? '', {
    body: notification?.body ?? '',
  });
}
