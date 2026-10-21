import { asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from './customer';
import { EXPORT_COLUMNS, customerToExportRow, parseImportTable } from './import';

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
