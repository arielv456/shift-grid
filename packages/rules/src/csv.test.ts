import { describe, expect, it } from 'vitest';
import { CSV_BOM, csvCell, toCsv } from './csv.ts';

describe('csvCell', () => {
  it.each(['=SUM(A1:A2)', '+972', '-1', '@cmd'])('prefixes %s with an apostrophe', (text) => {
    expect(csvCell(text)).toBe(`'${text}`);
  });

  it('keeps a negative number a number', () => {
    expect(csvCell(-2)).toBe('-2');
  });

  it('quotes a cell with a comma, a quote or a line break, doubling the quotes', () => {
    expect(csvCell('א, ב')).toBe('"א, ב"');
    expect(csvCell('שומר "ותיק"')).toBe('"שומר ""ותיק"""');
    expect(csvCell('שורה\nשנייה')).toBe('"שורה\nשנייה"');
  });

  it('quotes a formula cell after prefixing it', () => {
    expect(csvCell('=1,2')).toBe(`"'=1,2"`);
  });

  it('leaves plain Hebrew as it is', () => {
    expect(csvCell('משמרת לילה')).toBe('משמרת לילה');
  });
});

describe('toCsv', () => {
  it('starts with the byte-order mark and ends every row with CRLF', () => {
    const csv = toCsv(
      ['שם', 'סך הכול'],
      [
        ['חבר א', 4],
        ['=evil', -1],
      ],
    );
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toBe(`${CSV_BOM}שם,סך הכול\r\nחבר א,4\r\n'=evil,-1\r\n`);
  });

  it('writes the header alone when there are no rows', () => {
    expect(toCsv(['שם'], [])).toBe(`${CSV_BOM}שם\r\n`);
  });
});
