// Whether the desktop layout applies (side menu, centred dialogs), for a part whose markup — not only
// its styles — differs, such as the roster sheet turning on its side. Read on the first render, so a
// desktop never flashes the phone layout.
import { useMediaQuery } from '@mantine/hooks';
import { LAYOUT } from '../theme/tokens.ts';

const DESKTOP_QUERY = `(min-width: ${String(LAYOUT.desktopMin)}px)`;

export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_QUERY, undefined, { getInitialValueInEffect: false });
}
