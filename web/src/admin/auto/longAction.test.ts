import { describe, expect, it } from 'vitest';
import type { Answer } from '../../api/call.ts';
import { clearLongError, longStateOf, startLong } from './longAction.ts';

type RunAnswer = Answer<{ draftId: string }, 'PUBLISHING'>;

/** A call whose answer the test hands over when it chooses. */
function deferred(): {
  send: () => Promise<RunAnswer>;
  answer: (value: RunAnswer) => Promise<void>;
} {
  let resolve: (value: RunAnswer) => void = () => undefined;
  const promise = new Promise<RunAnswer>((done) => {
    resolve = done;
  });
  return {
    send: () => promise,
    answer: async (value) => {
      resolve(value);
      await promise;
      await Promise.resolve();
    },
  };
}

// The store lives for the page, so each test uses its own key.
describe('startLong', () => {
  it('waits for the answer, then keeps the new draft and clears the pending run', async () => {
    const call = deferred();
    startLong('k-ok', { kind: 'run', fromDraftId: 'd-0' }, call.send, (answer) => ({
      draftId: answer.draftId,
    }));
    expect(longStateOf('k-ok').pending).toMatchObject({ kind: 'run', fromDraftId: 'd-0' });
    await call.answer({ ok: true, draftId: 'd-1' });
    expect(longStateOf('k-ok')).toMatchObject({ pending: null, draftId: 'd-1', error: null });
  });

  it('ignores a second start while one waits for its answer', async () => {
    const first = deferred();
    let isSecondSent = false;
    startLong('k-twice', { kind: 'run', fromDraftId: null }, first.send, () => ({}));
    startLong(
      'k-twice',
      { kind: 'publish', fromDraftId: 'd-1' },
      () => {
        isSecondSent = true;
        return first.send();
      },
      () => ({}),
    );
    expect(isSecondSent).toBe(false);
    expect(longStateOf('k-twice').pending?.kind).toBe('run');
    await first.answer({ ok: true, draftId: 'd-2' });
  });

  it('keeps a refusal with the draft shown when it started, until cleared', async () => {
    const call = deferred();
    startLong('k-error', { kind: 'run', fromDraftId: 'd-0' }, call.send, () => ({}));
    await call.answer({ ok: false, code: 'NETWORK' });
    expect(longStateOf('k-error')).toMatchObject({
      pending: null,
      error: { kind: 'run', code: 'NETWORK', fromDraftId: 'd-0' },
    });
    clearLongError('k-error');
    expect(longStateOf('k-error').error).toBeNull();
  });

  it('follows the draft being published from the start, before any answer', () => {
    const call = deferred();
    startLong(
      'k-follow',
      { kind: 'publish', fromDraftId: 'd-5', followDraftId: 'd-5' },
      call.send,
      () => ({}),
    );
    expect(longStateOf('k-follow').draftId).toBe('d-5');
  });
});
