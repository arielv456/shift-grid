// One user action that calls the server: while it runs the button is disabled, a refusal is kept as a
// code for the screen to explain, and a success runs the screen's follow-up (close a sheet, show a toast).
// With `watched`, the action stays busy after an ok answer until the screen's data shows it, and only then
// runs the follow-up, so a sheet never closes onto a screen that still shows the old value.
import { useRef, useState } from 'react';
import { useAwaitUpdate } from './awaitUpdate.ts';
import type { Answer } from './call.ts';

type Ok<Result> = Extract<Result, { ok: true }>;

export type Action = {
  isBusy: boolean;
  /** The code of the last refusal, until the next attempt. */
  errorCode: string | null;
  clearError: () => void;
  /** `changed`: false for an ok answer that changed nothing (it only asks for a decision), so nothing is awaited. */
  run: <Result extends Answer<object, string>>(
    send: () => Promise<Result>,
    onOk?: (answer: Ok<Result>) => void,
    changed?: (answer: Ok<Result>) => boolean,
  ) => void;
};

type Sending = {
  isSendingNow: { current: boolean };
  setIsSending: (isSending: boolean) => void;
  setErrorCode: (code: string | null) => void;
  update: ReturnType<typeof useAwaitUpdate>;
};

/** `watched`: the listener values (documents, collections) the screen shows the change in. */
export function useAction(watched: readonly unknown[] = []): Action {
  const [isSending, setIsSending] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  // A ref, not the state: two presses in one frame both see the state from before the first.
  const isSendingNow = useRef(false);
  const update = useAwaitUpdate(watched);
  const isBusy = isSending || update.isWaiting;
  const sending: Sending = { isSendingNow, setIsSending, setErrorCode, update };
  const run: Action['run'] = (send, onOk, changed = () => true) => {
    if (isSendingNow.current || isBusy) return;
    runAction(sending, watched, { send, onOk, changed });
  };
  return { isBusy, errorCode, clearError: clearing(setErrorCode), run };
}

const clearing = (setErrorCode: (code: null) => void) => (): void => {
  setErrorCode(null);
};

type Run<Result extends Answer<object, string>> = {
  send: () => Promise<Result>;
  onOk: ((answer: Ok<Result>) => void) | undefined;
  changed: (answer: Ok<Result>) => boolean;
};

function runAction<Result extends Answer<object, string>>(
  sending: Sending,
  since: readonly unknown[],
  { send, onOk, changed }: Run<Result>,
): void {
  setSending(sending, true);
  sending.setErrorCode(null);
  // `call` never rejects: a call that got no answer comes back as the NETWORK code.
  void send().then((answer) => {
    setSending(sending, false);
    if (answer.ok) followUp(sending, since, answer as Ok<Result>, { onOk, changed });
    else sending.setErrorCode(answer.code);
  });
}

function setSending(sending: Sending, isOn: boolean): void {
  sending.isSendingNow.current = isOn;
  sending.setIsSending(isOn);
}

/** The follow-up (close the sheet, the toast) comes when the screen shows the change, not before. */
function followUp<Result extends Answer<object, string>>(
  sending: Sending,
  since: readonly unknown[],
  answer: Ok<Result>,
  { onOk, changed }: Omit<Run<Result>, 'send'>,
): void {
  const done = (): void => {
    onOk?.(answer);
  };
  if (since.length > 0 && changed(answer)) sending.update.waitFrom(since, done);
  else done();
}
