// Turns the tokens into CSS custom properties (`--sg-*`). Mantine injects them for the active colour
// scheme, so component styles never contain a raw colour, radius or size.
import type { CSSVariablesResolver } from '@mantine/core';
import {
  BORDER,
  COLORS,
  FONT_FAMILY_DISPLAY,
  FONT_SIZE,
  LAYER,
  RADIUS,
  SIZE,
  SPACE,
  type ColorScheme,
} from './tokens.ts';

const kebab = (name: string): string =>
  name.replace(/[A-Z0-9]+/g, (part) => `-${part.toLowerCase()}`);
const px = (value: number): string => `${String(value)}px`;
// Type sizes follow the reader's own browser font size (text at 200% must not break).
const ROOT_FONT_PX = 16;
const rem = (value: number): string => `${String(value / ROOT_FONT_PX)}rem`;

function group(
  prefix: string,
  values: Record<string, number>,
  unit: (value: number) => string = px,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [`--sg-${prefix}-${kebab(name)}`, unit(value)]),
  );
}

/** `--sg-bg`, `--sg-on-primary`, … for one scheme, plus Mantine's own body colours so both agree. */
export function colorVariables(scheme: ColorScheme): Record<string, string> {
  const colors = COLORS[scheme];
  return {
    ...Object.fromEntries(
      Object.entries(colors).map(([name, value]) => [`--sg-${kebab(name)}`, value]),
    ),
    '--mantine-color-body': colors.bg,
    '--mantine-color-text': colors.text,
  };
}

/** Scheme-independent variables: radii, sizes, type sizes and spacing steps. */
export function staticVariables(): Record<string, string> {
  return {
    ...group('radius', RADIUS),
    ...group('size', SIZE),
    '--sg-scroll-header': rem(SIZE.mobileHeader),
    '--sg-scroll-bottom-bar': rem(SIZE.bottomBar),
    ...group('font', FONT_SIZE, rem),
    ...group('border', BORDER),
    '--sg-font-display': FONT_FAMILY_DISPLAY,
    '--sg-layer-header': String(LAYER.header),
    '--sg-layer-toast': String(LAYER.toast),
    ...Object.fromEntries(SPACE.map((step) => [`--sg-space-${String(step)}`, px(step)])),
  };
}

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: staticVariables(),
  light: colorVariables('light'),
  dark: colorVariables('dark'),
});
