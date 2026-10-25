import { asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from './customer';
import { rfc4180Csv } from './csv';
import {
  EXPORT_COLUMNS,
  customerToExportRow,
  fromSpreadsheetSafe,
  parseImportTable,
  spreadsheetSafe,
} from './import';

describe('parseImportTable', () => {
  it('validates headers', () => {
    const noName = parseImportTable({ headers: ['phone'], rows: [] });
    expect(!noName.ok && noName.error.code).toBe('CUSTOMER_IMPORT_INVALID');
    const noContact = parseImportTable({ headers: ['display_name'], rows: [] });
    expect(!noContact.ok && noContact.error.code).toBe('CUSTOMER_IMPORT_INVALID');
    const tooMany = parseImportTable(
      {
        headers: ['display_name', 'phone'],
        rows: [
          ['a', '1'],
          ['b', '2'],
        ],
      },
      1,
    );
    expect(!tooMany.ok && tooMany.error.code).toBe('CUSTOMER_IMPORT_TOO_LARGE');
  });

  it('reports errors per row and normalises good rows', () => {
    const r = parseImportTable({
      headers: [
        'Display Name',
        'PHONE',
        'email',
        'tags',
        'is-b2b',
        'consent_marketing',
        'gstin',
        'ignored',
      ],
      rows: [
        ['Ravi Kumar', '9876543210', '', 'vip; Regular', 'yes', 'true', '', 'x'],
        ['', '9876543211', '', '', '', '', '', ''],
        ['Dup', '98765 43210', '', '', 'maybe', 'nah', '', ''],
        ['No contact', '', '', '', '', '', '', ''],
        ['Bad gstin', '', 'b@example.com', '', '', '', 'bad', ''],
        ['Too wide', '9876543212', '', '', '', '', '', '', 'extra'],
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.validCount).toBe(1);
    expect(r.value.invalidCount).toBe(5);
    const [ok, blank, dup, none, gstin, wide] = r.value.rows;
    expect(ok?.rowNumber).toBe(2);
    expect(ok?.profile).toMatchObject({
      displayName: 'Ravi Kumar',
      phone: '+919876543210',
      tags: ['regular', 'vip'],
      isB2b: true,
      consent: { marketing: true, whatsapp: false },
    });
    expect(blank?.errors[0]).toMatch(/displayName/);
    expect(dup?.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/is_b2b/),
        expect.stringMatching(/consent_marketing/),
        expect.stringMatching(/duplicate in file/),
      ]),
    );
    expect(none?.errors).toEqual(['phone or email is required']);
    expect(gstin?.errors[0]).toMatch(/gstin/i);
    expect(wide?.errors).toContain('more cells than headers');
  });
});

describe('customerToExportRow', () => {
  it('writes every export column', () => {
    const customer: CustomerProps = {
      id: asId('cccccccc-0000-4000-8000-000000000001'),
      organizationId: WELL_KNOWN.organizationA,
      displayName: 'Ravi',
      phone: '+919876543210',
      email: null,
      gstin: null,
      isB2b: false,
      birthday: '1990-01-01',
      tags: ['a', 'b'],
      notes: 'n',
      consent: { marketing: true, whatsapp: false },
      userId: WELL_KNOWN.ownerA,
      linkedAt: null,
      mergedIntoId: null,
      source: 'import',
      status: 'active',
      version: 1,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      createdBy: null,
      deletedAt: null,
    };
    const row = customerToExportRow(customer, {
      customerId: customer.id,
      organizationId: customer.organizationId,
      visitCount: 3,
      lifetimeSpend: money.paise(123_450),
      outstanding: money.zero(),
      firstPurchaseAt: new Date('2026-02-01T00:00:00.000Z'),
      lastPurchaseAt: null,
      updatedAt: new Date(),
    });
    expect(row).toHaveLength(EXPORT_COLUMNS.length);
    expect(row).toEqual([
      'Ravi',
      '+919876543210',
      '',
      '',
      'no',
      '1990-01-01',
      'a;b',
      'n',
      'yes',
      'no',
      customer.id,
      'import',
      'yes',
      '3',
      '1234.50',
      '0.00',
      '2026-02-01T00:00:00.000Z',
      '',
      '2026-01-01T00:00:00.000Z',
    ]);
    expect(customerToExportRow(customer, null).slice(13, 18)).toEqual([
      '0',
      '0.00',
      '0.00',
      '',
      '',
    ]);
  });
});

describe('CSV injection guard', () => {
  it('makes free-text cells that a spreadsheet would run as formulas inert', () => {
    expect(spreadsheetSafe('=HYPERLINK("http://x","y")')).toBe('\'=HYPERLINK("http://x","y")');
    expect(spreadsheetSafe('+1+2')).toBe("'+1+2");
    expect(spreadsheetSafe('-2')).toBe("'-2");
    expect(spreadsheetSafe('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(spreadsheetSafe('\tx')).toBe("'\tx");
    expect(spreadsheetSafe("'=x")).toBe("''=x");
    expect(spreadsheetSafe('Ravi = Kumar')).toBe('Ravi = Kumar');
    expect(spreadsheetSafe("O'Neil")).toBe("O'Neil");
    expect(spreadsheetSafe('')).toBe('');
  });

  it('round-trips every string', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), (value) => {
        expect(fromSpreadsheetSafe(spreadsheetSafe(value))).toBe(value);
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(
        fc.constantFrom('=', '+', '-', '@', '\t', "'"),
        fc.string({ maxLength: 8 }),
        (start, rest) => {
          const value = `${start}${rest}`;
          expect(fromSpreadsheetSafe(spreadsheetSafe(value))).toBe(value);
        },
      ),
    );
  });

  it('exports dangerous names as text and imports them back unchanged', () => {
    const customer: CustomerProps = {
      id: asId('cccccccc-0000-4000-8000-000000000002'),
      organizationId: WELL_KNOWN.organizationA,
      displayName: '=cmd|"/c calc"!A1',
      phone: '+919876543210',
      email: null,
      gstin: null,
      isB2b: false,
      birthday: null,
      tags: ['-vip', 'ok'],
      notes: '@risk',
      consent: { marketing: false, whatsapp: false },
      userId: null,
      linkedAt: null,
      mergedIntoId: null,
      source: 'manual',
      status: 'active',
      version: 1,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      createdBy: null,
      deletedAt: null,
    };
    const row = customerToExportRow(customer, null);
    expect(row[0]).toBe('\'=cmd|"/c calc"!A1');
    expect(row[1]).toBe('+919876543210');
    expect(row[6]).toBe("'-vip;ok");
    expect(row[7]).toBe("'@risk");
    const csv = rfc4180Csv.serialize({ headers: [...EXPORT_COLUMNS], rows: [row] });
    const table = rfc4180Csv.parse(csv);
    expect(table.ok).toBe(true);
    if (!table.ok) return;
    const imported = parseImportTable(table.value);
    expect(imported.ok && imported.value.rows[0]?.profile).toMatchObject({
      displayName: '=cmd|"/c calc"!A1',
      phone: '+919876543210',
      tags: ['-vip', 'ok'],
      notes: '@risk',
    });
  });
});
