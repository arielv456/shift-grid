import { describe, expect, it } from 'vitest';
import { changedValues, flatten } from './org-settings.ts';

describe('settings in the audit log', () => {
  it('flattens a settings block to dotted keys with plain values, lists included', () => {
    expect(
      flatten({
        timezone: 'Asia/Jerusalem',
        settings: { shabbat: { enabled: true, start: '16:00' }, alerts: [24, 6], quiet: null },
      }),
    ).toEqual({
      timezone: 'Asia/Jerusalem',
      'settings.shabbat.enabled': true,
      'settings.shabbat.start': '16:00',
      'settings.alerts.0': 24,
      'settings.alerts.1': 6,
      'settings.quiet': null,
    });
  });

  it('keeps only what changed, with null for a value that exists on one side only', () => {
    expect(
      changedValues(
        { a: 1, b: 'same', 'list.0': 24, 'list.1': 6 },
        { a: 2, b: 'same', 'list.0': 24 },
      ),
    ).toEqual({ before: { a: 1, 'list.1': 6 }, after: { a: 2, 'list.1': null } });
  });
});
