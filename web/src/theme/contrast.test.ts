import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';
import { COLORS, CONTROL_EDGE_PAIRS, TEXT_PAIRS, type ColorScheme } from './tokens.ts';

const AA_NORMAL_TEXT = 4.5;
const AA_NON_TEXT = 3;

describe('contrastRatio', () => {
  it('gives 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#1D6B4E', '#1D6B4E')).toBeCloseTo(1, 5);
  });

  it('rejects anything that is not #RRGGBB', () => {
    expect(() => contrastRatio('green', '#FFFFFF')).toThrow();
  });
});

describe('design tokens meet WCAG AA for text', () => {
  const cases = (['light', 'dark'] as ColorScheme[]).flatMap((scheme) =>
    TEXT_PAIRS.map(([foreground, background]) => ({ scheme, foreground, background })),
  );

  it.each(cases)('$foreground on $background, $scheme', ({ scheme, foreground, background }) => {
    const ratio = contrastRatio(COLORS[scheme][foreground], COLORS[scheme][background]);
    expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});

describe('control edges meet WCAG AA for non-text contrast (1.4.11)', () => {
  const cases = (['light', 'dark'] as ColorScheme[]).flatMap((scheme) =>
    CONTROL_EDGE_PAIRS.map(([edge, background]) => ({ scheme, edge, background })),
  );

  it.each(cases)('$edge on $background, $scheme', ({ scheme, edge, background }) => {
    const ratio = contrastRatio(COLORS[scheme][edge], COLORS[scheme][background]);
    expect(ratio).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});
