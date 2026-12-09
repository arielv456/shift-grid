/** The class names that are set, joined for `className`; empty, false and missing ones are left out. */
export const classNames = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(' ');
