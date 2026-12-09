// Design tokens of direction A, "Notice board".
// The only place colours, radii and sizes are written as values; everything else uses the CSS variables
// that css-variables.ts derives from this file (AGENTS.md: tokens only).

export type ColorScheme = 'light' | 'dark';

export const COLORS = {
  light: {
    bg: '#FAFAF7',
    surface: '#FFFFFF',
    surface2: '#EFEFEA',
    text: '#1A1A17',
    muted: '#55554D',
    line: '#DADAD3',
    lineStrong: '#85857B',
    primary: '#1D6B4E',
    onPrimary: '#FFFFFF',
    primarySoft: '#DCEFE6',
    ok: '#1D6B4E',
    okSoft: '#DCEFE6',
    warn: '#8A4B00',
    warnSoft: '#FCEBD3',
    danger: '#A3271F',
    dangerSoft: '#F9E0DD',
    // The part of the day a shift starts in, and the Shabbat/holiday tag.
    dayPart: '#8A5A00',
    dayPartSoft: '#FCEBC4',
    eveningPart: '#9A3B1B',
    eveningPartSoft: '#FADCCF',
    nightPart: '#3C3489',
    nightPartSoft: '#E3E1FA',
    holy: '#6B2C85',
    holySoft: '#F4E4FA',
    // The highlighter on your own shift (roster sheet) and the tint of its cell.
    mark: '#FFE566',
    onMark: '#1A1A17',
    markSoft: '#FFF8D6',
  },
  dark: {
    bg: '#141413',
    surface: '#1E1E1C',
    surface2: '#282825',
    text: '#F2F2EC',
    muted: '#B4B4AA',
    line: '#36362F',
    lineStrong: '#7D7D73',
    primary: '#5CC79A',
    onPrimary: '#0E1F17',
    primarySoft: '#1F3A2F',
    ok: '#5CC79A',
    okSoft: '#1F3A2F',
    warn: '#F2B766',
    warnSoft: '#3A2C17',
    danger: '#F28B82',
    dangerSoft: '#3B1E1B',
    dayPart: '#F2C35B',
    dayPartSoft: '#3A2E14',
    eveningPart: '#F29B7A',
    eveningPartSoft: '#3D2219',
    nightPart: '#ABA5F2',
    nightPartSoft: '#262447',
    holy: '#D9A6EE',
    holySoft: '#33213D',
    mark: '#E5CC45',
    onMark: '#1A1A17',
    markSoft: '#33301A',
  },
} as const satisfies Record<ColorScheme, Record<string, string>>;

/**
 * Mantine wants ten shades of its primary colour for its own parts (loader, alerts). Shade 4 is the dark
 * primary and shade 8 the light primary; the rest run between the soft and the strong green of the design.
 */
export const GREEN_SCALE = [
  COLORS.light.primarySoft,
  '#C2E3D3',
  '#A3D6BF',
  '#7FCDAC',
  COLORS.dark.primary,
  '#3FA57C',
  '#2E8A65',
  '#247A59',
  COLORS.light.primary,
  '#134A36',
] as const;

export type ColorToken = keyof (typeof COLORS)['light'];

/** Radii in px, by role. */
export const RADIUS = {
  card: 12,
  authCard: 16,
  banner: 12,
  control: 12,
  menuItem: 8,
  /** A cell of the roster sheet and the dashed slot inside a free one. */
  cell: 8,
  logo: 8,
  pill: 99,
} as const;

/** Sizes in px. Touch targets are at least 44. */
export const SIZE = {
  touch: 44,
  avatar: 36,
  mark: 34,
  icon: 20,
  iconMedium: 18,
  iconSmall: 16,
  /** An icon inside a chip (M06, the locked push chip). */
  iconChip: 14,
  progress: 10,
  buttonPrimary: 52,
  buttonSecondary: 48,
  navItem: 58,
  sideMenu: 260,
  dialog: 520,
  /** Distance of the toast from the bottom of the screen on a phone (above the bottom bar). */
  toastOffset: 96,
  /** Height of the bottom bar: 1 line + 6 + 58 + 12. Focused elements must not scroll under it. */
  bottomBar: 77,
  /** Height of the sticky page header on a phone. */
  mobileHeader: 72,
  /** The sign-in and join card (M01-Auth): its width, its logo and the icon of a state. */
  authCard: 440,
  authLogo: 56,
  iconAuth: 28,
  iconState: 32,
  /** The step badge of the period steps (A02). */
  adminIcon: 40,
  /** The inner section menu of the settings screen on a desktop (A05-Settings). */
  sectionMenu: 200,
  /** A table scrolls sideways below this width instead of squeezing its columns. */
  tableMin: 560,
  /** The period picker beside the report's actions (A07-Reports). */
  picker: 240,
  checkbox: 22,
  /** The overview's week grid on a desktop (A01-Overview): a cell's height and the row-name column. */
  gridCell: 56,
  gridLabel: 64,
  /** A short number field: a limit or a count (A03-Period, rules). */
  numberField: 88,
  /** A shift to choose when proposing a swap (M05-Swaps, two lines). */
  swapCandidate: 60,
  /** Widths below which a wrapping row breaks: the search box, a text beside buttons, the settings body. */
  flexSearch: 220,
  flexText: 200,
  flexBody: 420,
  /** The text of a shift card on the board before its chip wraps below it (M03-Board). */
  flexShift: 120,
  /** The line chart of the super-admin's usage screen. */
  chartHeight: 150,
  /** The roster sheet: a cell's least height, and the category column on a desktop. */
  rosterCell: 64,
  rosterLabel: 150,
  /** Loading placeholders (S01-States). */
  skeletonCard: 150,
  skeletonRow: 76,
} as const;

/** Border and focus-ring widths in px. */
export const BORDER = { thin: 1, strong: 1.5, focus: 3, focusOffset: 2, indicator: 3 } as const;

/** Type sizes in px, as used across the design files. */
export const FONT_SIZE = {
  nav: 13,
  secondary: 14,
  small: 15,
  body: 16,
  button: 17,
  heading3: 18,
  heading2: 21,
  headline: 22,
  figure: 26,
  heading1: 28,
  /** The turn's countdown (M02-Home "your turn"). */
  timer: 40,
  /** The figures' sizes — the hours of a shift or a roster column, a date, home's big count. */
  displayHours: 15,
  displayDate: 24,
  displayCount: 56,
} as const;

export const FONT_FAMILY = "'Rubik', system-ui, sans-serif";

/**
 * The face for figures: day numbers, hours, the big count.: Rubik at its heaviest weights, since
 * Karantina's Latin digits read wrongly on phones (its 8 as a 0, a notch in the 7).
 */
export const FONT_FAMILY_DISPLAY = "'Rubik', system-ui, sans-serif";

/** Spacing steps in px, as they appear in the design files as paddings and gaps. */
export const SPACE = [2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 48] as const;

/** Layout widths in px. Desktop layout starts where the side menu and a content column both fit. */
export const LAYOUT = { desktopMin: 900 } as const;

/** Stacking order of the fixed parts of the shell. */
export const LAYER = { header: 5, toast: 10 } as const;

/**
 * Every foreground/background pair the design puts text on. The contrast test requires WCAG AA
 * (4.5:1) for each, in both schemes.
 */
export const TEXT_PAIRS: readonly (readonly [ColorToken, ColorToken])[] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface2'],
  ['text', 'primarySoft'],
  ['text', 'dangerSoft'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'surface2'],
  ['primary', 'bg'],
  ['primary', 'surface'],
  ['primary', 'primarySoft'],
  ['onPrimary', 'primary'],
  ['ok', 'okSoft'],
  ['warn', 'warnSoft'],
  ['warn', 'surface'],
  ['danger', 'dangerSoft'],
  ['danger', 'surface'],
  // The cancel sheet's main button, and the status bars of the shared system states.
  ['onPrimary', 'danger'],
  ['text', 'warnSoft'],
  // Toast: inverted colours (design: background = text, text = bg).
  ['bg', 'text'],
  // The part-of-day icons and the Shabbat/holiday tag keep text contrast on their tiles.
  ['dayPart', 'dayPartSoft'],
  ['eveningPart', 'eveningPartSoft'],
  ['nightPart', 'nightPartSoft'],
  ['holy', 'holySoft'],
  // A shift row's hours in its part's colour.
  ['dayPart', 'surface'],
  ['eveningPart', 'surface'],
  ['nightPart', 'surface'],
  // Your own shift on the roster — the highlighted words and the tinted cell around them.
  ['onMark', 'mark'],
  ['text', 'markSoft'],
  ['muted', 'markSoft'],
];

/**
 * The edge of a control that has no other outline (inputs, choice buttons) against what it sits on:
 * WCAG 1.4.11 asks for 3:1. The design's `line` is for dividers and card edges only.
 */
export const CONTROL_EDGE_PAIRS: readonly (readonly [ColorToken, ColorToken])[] = [
  ['lineStrong', 'surface'],
  ['lineStrong', 'bg'],
  ['lineStrong', 'surface2'],
];
