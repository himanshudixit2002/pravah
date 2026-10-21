import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CsvBuilder, escapeCsvField, neutralizeFormula, parseCsv } from './csv';

describe('escapeCsvField', () => {
  it('quotes only when needed and doubles embedded quotes', () => {
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('line\nbreak')).toBe('"line\nbreak"');
    expect(escapeCsvField(' padded ')).toBe(' padded ');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(12)).toBe('12');
    expect(escapeCsvField(true)).toBe('true');
  });
});

describe('neutralizeFormula', () => {
  it('prefixes spreadsheet formula triggers with an apostrophe', () => {
    expect(neutralizeFormula('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(neutralizeFormula('+1')).toBe("'+1");
    expect(neutralizeFormula('-1')).toBe("'-1");
    expect(neutralizeFormula('@cmd')).toBe("'@cmd");
    expect(neutralizeFormula('\tx')).toBe("'\tx");
    expect(neutralizeFormula('safe')).toBe('safe');
    expect(neutralizeFormula('')).toBe('');
  });
});

describe('CsvBuilder + parseCsv', () => {
  it('writes a header, rows and CRLF terminators', () => {
    const csv = new CsvBuilder(['id', 'name']);
    csv.appendRow(['1', 'Chai, Point']);
    csv.appendRow([2, null]);
    expect(csv.rowCount).toBe(3);
    expect(csv.toString()).toBe('id,name\r\n1,"Chai, Point"\r\n2,\r\n');
    expect(csv.approximateLength).toBe(csv.toString().length);
    expect(parseCsv(csv.toString())).toEqual([
      ['id', 'name'],
      ['1', 'Chai, Point'],
      ['2', ''],
    ]);
  });

  it('starts empty without a header', () => {
    const csv = new CsvBuilder();
    expect(csv.rowCount).toBe(0);
    expect(csv.toString()).toBe('');
    expect(parseCsv('')).toEqual([]);
  });

  it('parses LF-only input and input without a trailing terminator', () => {
    expect(parseCsv('a,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseCsv('"multi\r\nline",x\r\n')).toEqual([['multi\r\nline', 'x']]);
  });

  const rowsArb = fc.array(
    fc.array(fc.string({ unit: 'grapheme', maxLength: 20 }), { minLength: 1, maxLength: 5 }),
    { maxLength: 15 },
  );

  it('property: quoting round-trips arbitrary unicode rows', () => {
    fc.assert(
      fc.property(rowsArb, (rows) => {
        const csv = new CsvBuilder();
        for (const row of rows) csv.appendRow(row);
        expect(parseCsv(csv.toString())).toEqual(rows);
      }),
    );
  });
});
