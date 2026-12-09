import { describe, expect, it } from 'vitest';
import { refusalFor, type SwapRefusal } from './guard.ts';

const refusal = (side: 'from' | 'to', code: string): SwapRefusal => ({
  ok: false,
  side,
  code,
  ruleId: 'q-night',
  params: { categoryId: 'night', max: 2 },
});

describe('refusalFor', () => {
  it("gives the caller their own side's reason whole", () => {
    expect(refusalFor(refusal('from', 'RESTRICTED'), 'from')).toEqual(
      refusal('from', 'RESTRICTED'),
    );
  });

  it("hides the other side's rule and values behind OTHER_SIDE", () => {
    for (const code of ['RESTRICTED', 'BELOW_MIN', 'NOT_QUALIFIED', 'TOTAL_MAX', 'OVERLAP']) {
      expect(refusalFor(refusal('to', code), 'from')).toEqual({
        ok: false,
        side: 'to',
        code: 'OTHER_SIDE',
        params: {},
      });
    }
  });

  it('keeps the window codes, which concern both shifts alike', () => {
    for (const code of ['SWAP_CUTOFF', 'SHIFT_STARTED']) {
      expect(refusalFor(refusal('from', code), 'to')).toEqual(refusal('from', code));
    }
  });
});
