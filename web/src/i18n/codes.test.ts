import { CHECK_CODES, FEASIBILITY_CODES } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import he from './he.json';
import { t, type MessageKey } from './index.ts';

describe('copy for rule codes', () => {
  it('has a message for every assignment-check code, so no code is ever shown raw', () => {
    const missing = CHECK_CODES.filter((code) => !(code in he.blocked));
    expect(missing).toEqual([]);
  });

  it('has a board chip and a sheet title for every assignment-check code', () => {
    const missingChip = CHECK_CODES.filter((code) => !(code in he.board.reason));
    const missingTitle = CHECK_CODES.filter((code) => !(code in he.board.title));
    expect([...missingChip, ...missingTitle]).toEqual([]);
  });

  it('has a message for every feasibility code', () => {
    const missing = FEASIBILITY_CODES.filter((code) => !(code in he.feasibility));
    expect(missing).toEqual([]);
  });

  it('has messages for the answers that are not rule failures', () => {
    expect(Object.keys(he.blocked)).toEqual(
      expect.arrayContaining([
        'OTHER_ORG_OVERLAP',
        'BUSY',
        'PERIOD_CLOSED_opensAt',
        'PERIOD_CLOSED_notYourTurn',
        'PERIOD_CLOSED_notYourTurnAt',
        'STAGE_CAP_round',
      ]),
    );
  });

  it('formats every rule message from the values the engine and the screens supply', () => {
    // The engine gives numbers and IDs; the screen resolves IDs and instants to these display names.
    const values = {
      qualification: 'נהיגה',
      category: 'לילה',
      label: 'לילה',
      cap: 1,
      max: 2,
      restHours: 8,
      day: 'יום שלישי 8.12',
      hours: '22:00–06:00',
      when: 'יום שלישי 8.12 בשעה 08:00',
      needed: 5,
      offered: 3,
      places: 9,
      capacity: 6,
      members: 2,
      member: 'שם לדוגמה',
      post: 'שער',
    };
    const keys = [
      ...Object.keys(he.blocked).map((key) => `blocked.${key}`),
      ...Object.keys(he.board.title).map((key) => `board.title.${key}`),
      ...Object.keys(he.feasibility).map((key) => `feasibility.${key}`),
    ] as MessageKey[];
    // A missing ICU argument throws inside `t`; a leftover brace or `#` means a broken pattern.
    const broken = keys.filter((key) => /[{}#]/.test(t(key, values)) || t(key, values).length < 6);
    expect(broken).toEqual([]);
    // Chips are short by design ("full"); they only need to format.
    const chips = Object.keys(he.board.reason).map((key) => `board.reason.${key}` as MessageKey);
    expect(chips.filter((key) => /[{}#]/.test(t(key, values)))).toEqual([]);
  });
});
