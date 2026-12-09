// One action at a time, for the member's shift and swap actions: the ID whose call is running, or whose ok
// answer has not reached the screen yet. After an ok answer the action stays busy until the watched
// listener values move, so the sheet acts on the answer when the screen behind it already shows it.
import { useState } from 'react';
import { useAwaitUpdate } from './awaitUpdate.ts';

export type Watched = readonly unknown[];

type Answered = { ok: boolean };

function useAnswerWait(watched: Watched) {
  const [answeredId, setAnsweredId] = useState<string | null>(null);
  const update = useAwaitUpdate(watched);
  const after = async <Result extends Answered>(id: string, answer: Result): Promise<Result> => {
    if (!answer.ok || watched.length === 0) return answer;
    setAnsweredId(id);
    await new Promise<void>((resolve) => {
      update.waitFrom(watched, resolve);
    });
    return answer;
  };
  return { waitingId: update.isWaiting ? answeredId : null, after };
}

export type ActionRun = {
  busyId: string | null;
  run: <Result extends Answered>(id: string, send: () => Promise<Result>) => Promise<Result>;
};

/** `watched`: the listener values the change shows in; none means the action is done at its answer. */
export function useActionRun(watched: Watched): ActionRun {
  const [sendingId, setSendingId] = useState<string | null>(null);
  const { waitingId, after } = useAnswerWait(watched);
  const run: ActionRun['run'] = async (id, send) => {
    setSendingId(id);
    try {
      return await after(id, await send());
    } finally {
      setSendingId(null);
    }
  };
  return { busyId: sendingId ?? waitingId, run };
}
