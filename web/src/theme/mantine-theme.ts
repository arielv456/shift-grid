// Mantine is used for behaviour (modal focus trap, loader, alerts); the look comes from the tokens.
import { createTheme, type MantineColorsTuple } from '@mantine/core';
import { FONT_FAMILY, GREEN_SCALE, RADIUS } from './tokens.ts';

// GREEN_SCALE puts the light-scheme primary at shade 8 and the dark-scheme primary at shade 4.
const LIGHT_FILLED_SHADE = 8;
const DARK_FILLED_SHADE = 4;

export const mantineTheme = createTheme({
  fontFamily: FONT_FAMILY,
  headings: { fontFamily: FONT_FAMILY },
  // The design files set no font smoothing; Mantine's default would thin every glyph on macOS.
  fontSmoothing: false,
  colors: { green: [...GREEN_SCALE] as unknown as MantineColorsTuple },
  primaryColor: 'green',
  primaryShade: { light: LIGHT_FILLED_SHADE, dark: DARK_FILLED_SHADE },
  defaultRadius: RADIUS.control,
  autoContrast: true,
});
