// A retry of the same action must reach the server with the same request ID, so the server answers
// with what it already did instead of doing it twice. An action is "the same" when the callable, the org and
// the input are the same; the ID is kept only while the call has no answer yet (offline, timeout), and a new
// one is made as soon as the server has answered, whatever the answer.
const MAX_WAITING = 50;
const waiting = new Map<string, string>();

/** The key of one action: what is called, where, and with what. */
export function actionKey(name: string, orgId: string | undefined, input: object): string {
  return JSON.stringify([name, orgId ?? null, input]);
}

/** The request ID to send for this action: the one of an unanswered earlier attempt, or a new one. */
export function requestIdFor(key: string, create: () => string): string {
  const earlier = waiting.get(key);
  if (earlier !== undefined) return earlier;
  // A page that stays offline through many different actions must not grow this list without end.
  if (waiting.size >= MAX_WAITING) waiting.clear();
  const id = create();
  waiting.set(key, id);
  return id;
}

/** The server answered: the next attempt of this action is a new request. */
export function settle(key: string): void {
  waiting.delete(key);
}

/** How many times a `BUSY` answer is repeated before the screen offers "try again". */
export const BUSY_RETRIES = 3;
/** The first pause before a repeat; each next pause is twice as long. */
export const BUSY_PAUSE_MS = 250;

/**
 * Sends one attempt, and repeats it while the server answers `BUSY`. The caller sends the same request ID
 * every time, so an attempt that did commit is returned by the server, not done again.
 */
export async function repeatWhileBusy<Result>(
  send: () => Promise<Result>,
  isBusy: (answer: Result) => boolean,
  wait: (ms: number) => Promise<void>,
): Promise<Result> {
  let answer = await send();
  for (let retry = 0; retry < BUSY_RETRIES && isBusy(answer); retry += 1) {
    await wait(BUSY_PAUSE_MS * 2 ** retry);
    answer = await send();
  }
  return answer;
}
