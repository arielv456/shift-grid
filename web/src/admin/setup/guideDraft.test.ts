import { describe, expect, it } from 'vitest';
import { cutoffHours, EMPTY_DRAFT, MAX_CUTOFF_HOURS } from './guideDraft.ts';

describe("the guide's self-cancel value", () => {
  it("shows the org's saved value until something is typed", () => {
    expect(cutoffHours(EMPTY_DRAFT, 12)).toBe(12);
    expect(cutoffHours(EMPTY_DRAFT, null)).toBeNull();
  });

  it('takes a typed whole number of hours, 0 included, over the saved one', () => {
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: '0' }, 12)).toBe(0);
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: '24' }, 12)).toBe(24);
  });

  it('has no value for an emptied field, a fraction or a number past the bound', () => {
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: '' }, 12)).toBeNull();
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: '1.5' }, null)).toBeNull();
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: '-1' }, null)).toBeNull();
    const past = String(MAX_CUTOFF_HOURS + 1);
    expect(cutoffHours({ ...EMPTY_DRAFT, cutoffText: past }, null)).toBeNull();
  });
});
