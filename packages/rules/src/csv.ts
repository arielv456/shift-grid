// CSV export: UTF-8 with a byte-order mark so Excel reads Hebrew, and a cell that a spreadsheet
// would run as a formula prefixed with an apostrophe (CSV injection).

/** The byte-order mark Excel needs to read the file as UTF-8. */
export const CSV_BOM = '﻿';

/** A spreadsheet treats a cell starting with one of these as a formula. */
const FORMULA_STARTS = ['=', '+', '-', '@'];

/** A cell needs quotes when it holds a separator, a quote or a line break. */
const NEEDS_QUOTES = /[",\r\n]/;

export type CsvCell = string | number;

/** One cell: a formula start gets an apostrophe, then quotes when needed (RFC 4180). */
export function csvCell(value: CsvCell): string {
  const text = String(value);
  const safe =
    typeof value === 'string' && FORMULA_STARTS.some((start) => text.startsWith(start))
      ? `'${text}`
      : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The whole file: the mark, the header row, then each row, with CRLF line ends (RFC 4180, which Excel
 * expects). Numbers are written as they are, so a negative balance is not mistaken for a formula.
 */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}
