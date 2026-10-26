import { Money, Quantity } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CsvBuilder, escapeCsvField, neutralizeFormula, parseCsv, tableToCsv } from './csv';
import { cellText, reportTable } from './report-table';

describe('escapeCsvField', () => {
  it('quotes only when needed and doubles embedded quotes', () => {
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField('Chai, Point')).toBe('"Chai, Point"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('two\nlines')).toBe('"two\nlines"');
    expect(escapeCsvField('carriage\rreturn')).toBe('"carriage\rreturn"');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(false)).toBe('false');
  });
});

describe('neutralizeFormula', () => {
  it('keeps spreadsheet formulas as text', () => {
    for (const formula of ['=SUM(A1)', '+91', '-1', '@cmd', '\tx', '\rx']) {
      expect(neutralizeFormula(formula)).toBe(`'${formula}`);
    }
    expect(neutralizeFormula('Chai')).toBe('Chai');
  });
});

describe('CSV round trip', () => {
  const unit = fc.constantFrom(
    'a',
    'Z',
    '1',
    ' ',
    ',',
    '"',
    '\n',
    '\r',
    '\r\n',
    '=',
    'é',
    '₹',
    'क',
  );

  it('parses back exactly what was built (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(fc.string({ unit, maxLength: 12 }), { minLength: 1, maxLength: 6 }), {
          maxLength: 15,
        }),
        (rows) => {
          const csv = new CsvBuilder();
          for (const row of rows) csv.appendRow(row);
          expect(csv.rowCount).toBe(rows.length);
          expect(parseCsv(csv.toString())).toEqual(rows);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('parses LF files and files without a trailing terminator', () => {
    expect(parseCsv('a,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseCsv('')).toEqual([]);
  });
});

describe('tableToCsv', () => {
  it('formats cells by column type and neutralises only text', () => {
    const table = reportTable(
      [
        { key: 'name', label: 'Product', type: 'text' },
        { key: 'day', label: 'Day', type: 'date' },
        { key: 'qty', label: 'Quantity', type: 'quantity' },
        { key: 'revenue', label: 'Revenue', type: 'money' },
        { key: 'share', label: 'Share %', type: 'percent' },
        { key: 'count', label: 'Invoices', type: 'integer' },
      ],
      [
        {
          name: '=HYPERLINK("x")',
          day: '2026-10-20',
          qty: Quantity.of('2.5', 'kg'),
          revenue: Money.of(-1_250, 'INR'),
          share: 3_333n,
          count: 7,
        },
        {
          name: 'Tea, loose',
          day: null,
          qty: 1_500n,
          revenue: Money.of(99_900, 'INR'),
          share: null,
          count: 1n,
        },
      ],
      {
        name: 'Total',
        day: null,
        qty: null,
        revenue: Money.of(98_650, 'INR'),
        share: 10_000n,
        count: 8,
      },
    );
    expect(tableToCsv(table)).toBe(
      [
        'Product,Day,Quantity,Revenue,Share %,Invoices',
        `"'=HYPERLINK(""x"")",2026-10-20,2.5,-12.50,33.33,7`,
        '"Tea, loose",,1.5,999.00,,1',
        'Total,,,986.50,100.00,8',
        '',
      ].join('\r\n'),
    );
  });

  it('renders dates, datetimes and booleans', () => {
    const when = new Date('2026-10-20T05:30:00.000Z');
    expect(cellText(when, 'date')).toBe('2026-10-20');
    expect(cellText(when, 'datetime')).toBe('2026-10-20T05:30:00.000Z');
    expect(cellText(true, 'boolean')).toBe('true');
    expect(cellText(2_000n, 'quantity')).toBe('2');
    expect(cellText(12n, 'integer')).toBe('12');
  });
});
