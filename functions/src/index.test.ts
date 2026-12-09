import { describe, expect, it } from 'vitest';
import { CALLABLES } from './callables.ts';
import * as deployed from './index.ts';

describe('functions entry point', () => {
  it('deploys exactly the callables of the table the isolation tests walk', () => {
    // The dispatcher is run by Cloud Scheduler, and the calendar feed is a public HTTPS function whose
    // token is its key: neither has a caller to check.
    const callable = Object.keys(deployed).filter(
      (name) => name !== 'dispatcher' && name !== 'calendarFeed',
    );
    expect(callable.sort()).toEqual(Object.keys(CALLABLES).sort());
  });

  it('gives every callable a caller kind, and a role exactly when it is for org members', () => {
    const wrong = Object.entries(CALLABLES)
      .filter(
        ([, callable]) =>
          !['member', 'user', 'platformAdmin'].includes(callable.kind) ||
          (callable.role !== null) !== (callable.kind === 'member') ||
          callable.rateLimit.max <= 0,
      )
      .map(([name]) => name);
    expect(wrong).toEqual([]);
  });
});
