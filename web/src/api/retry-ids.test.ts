import { describe, expect, it } from 'vitest';
import { errorText } from './errors.ts';
import {
  actionKey,
  BUSY_PAUSE_MS,
  BUSY_RETRIES,
  repeatWhileBusy,
  requestIdFor,
  settle,
} from './retry-ids.ts';

function counter(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `id-${String(next)}`;
  };
}

describe('request IDs across retries', () => {
  it('reuses the ID while the action has no answer, and makes a new one after an answer', () => {
    const create = counter();
    const key = actionKey('addMember', 'org-1', { displayName: 'Test One' });
    expect(requestIdFor(key, create)).toBe('id-1');
    expect(requestIdFor(key, create)).toBe('id-1');
    settle(key);
    expect(requestIdFor(key, create)).toBe('id-2');
    settle(key);
  });

  it('treats another input, another org or another callable as another action', () => {
    const create = counter();
    const keys = [
      actionKey('addMember', 'org-1', { displayName: 'Test One' }),
      actionKey('addMember', 'org-1', { displayName: 'Test Two' }),
      actionKey('addMember', 'org-2', { displayName: 'Test One' }),
      actionKey('createOrg', undefined, { displayName: 'Test One' }),
    ];
    expect(new Set(keys.map((key) => requestIdFor(key, create))).size).toBe(4);
    keys.forEach(settle);
  });

  it('forgets unanswered actions rather than growing without end', () => {
    const create = counter();
    const first = actionKey('addMember', 'org-1', { n: 0 });
    const firstId = requestIdFor(first, create);
    for (let n = 1; n <= 60; n += 1) requestIdFor(actionKey('addMember', 'org-1', { n }), create);
    expect(requestIdFor(first, create)).not.toBe(firstId);
  });
});

describe('repeating a BUSY answer', () => {
  const busy = { ok: false, code: 'BUSY' };
  const done = { ok: true };

  it('repeats the same request 3 times with growing pauses, then gives the BUSY answer back', async () => {
    const sent: string[] = [];
    const pauses: number[] = [];
    const answer = await repeatWhileBusy(
      () => {
        sent.push('request-1');
        return Promise.resolve(busy);
      },
      (result) => result.code === 'BUSY',
      (ms) => {
        pauses.push(ms);
        return Promise.resolve();
      },
    );
    expect(answer).toBe(busy);
    expect(sent).toHaveLength(BUSY_RETRIES + 1);
    expect(pauses).toEqual([BUSY_PAUSE_MS, BUSY_PAUSE_MS * 2, BUSY_PAUSE_MS * 4]);
  });

  it('stops at the first answer that is not BUSY', async () => {
    const answers = [busy, done, busy];
    let calls = 0;
    const answer = await repeatWhileBusy<{ ok: boolean; code?: string }>(
      () => Promise.resolve(answers[calls++] ?? busy),
      (result) => result.code === 'BUSY',
      () => Promise.resolve(),
    );
    expect(answer).toBe(done);
    expect(calls).toBe(2);
  });

  it('keeps the request ID through the repeats and makes a new one once a real answer came', async () => {
    const create = counter();
    const key = actionKey('pickShift', 'org-1', { shiftId: 'shift-1' });
    const ids: string[] = [];
    let calls = 0;
    await repeatWhileBusy<{ ok: boolean; code?: string }>(
      () => {
        ids.push(requestIdFor(key, create));
        calls += 1;
        return Promise.resolve(calls < 3 ? busy : done);
      },
      (result) => result.code === 'BUSY',
      () => Promise.resolve(),
    );
    settle(key);
    expect(new Set(ids)).toEqual(new Set(['id-1']));
    expect(requestIdFor(key, create)).toBe('id-2');
    settle(key);
  });
});

describe('errorText', () => {
  it('gives a code its own sentence, and an unknown code the general one — never the raw code', () => {
    expect(errorText('LAST_ADMIN')).not.toBe(errorText('GENERIC'));
    expect(errorText('SOMETHING_NEW')).toBe(errorText('GENERIC'));
    expect(errorText('SOMETHING_NEW')).not.toContain('SOMETHING_NEW');
  });
});
