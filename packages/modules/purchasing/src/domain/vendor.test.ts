import { describe, expect, it } from 'vitest';
import { buildBankDetails, maskAccountNumber } from './bank-details';
import { buildGstin, gstinCheckCharacter, normalizeGstin, normalizePan } from './gstin';
import { FIXTURE_NOW, FIXTURE_ORG, aVendor, fixtureId } from './testing/fixtures';
import {
  archiveVendor,
  chargesGst,
  createVendor,
  dueDateFor,
  requireActiveVendor,
  updateVendor,
} from './vendor';

const GSTIN = buildGstin('27', 'AAPFU0939F');

describe('GSTIN and PAN', () => {
  it('accepts a GSTIN with a valid state and check character, normalising case and spaces', () => {
    expect(GSTIN).toHaveLength(15);
    expect(normalizeGstin(` ${GSTIN.toLowerCase()} `)).toBe(GSTIN);
    expect(gstinCheckCharacter(GSTIN.slice(0, 14))).toBe(GSTIN.charAt(14));
  });

  it('refuses a wrong check character, an unknown state and a malformed value', () => {
    const wrongCheck = `${GSTIN.slice(0, 14)}${GSTIN.charAt(14) === 'A' ? 'B' : 'A'}`;
    expect(normalizeGstin(wrongCheck)).toBeNull();
    expect(normalizeGstin(buildGstin('25', 'AAPFU0939F'))).toBeNull();
    expect(normalizeGstin('27AAPFU0939F1Z')).toBeNull();
    expect(normalizePan('aapfu0939f')).toBe('AAPFU0939F');
    expect(normalizePan('AAPF0939F')).toBeNull();
  });
});

describe('bank details', () => {
  it('masks the account number to its last four digits', () => {
    expect(maskAccountNumber('123456789012')).toBe('XXXXXXXX9012');
    const built = buildBankDetails({
      accountHolder: ' Sharma Traders ',
      accountNumber: '1234 5678 9012',
      ifsc: 'hdfc0001234',
      upiId: 'sharma@okhdfc',
    });
    expect(built).toEqual({
      ok: true,
      value: {
        accountHolder: 'Sharma Traders',
        bankName: null,
        accountNumberMasked: 'XXXXXXXX9012',
        ifsc: 'HDFC0001234',
        upiId: 'sharma@okhdfc',
      },
    });
  });

  it('keeps an already masked number and drops empty details', () => {
    const echoed = buildBankDetails({ accountNumber: 'XXXXXXXX9012' });
    expect(echoed.ok && echoed.value?.accountNumberMasked).toBe('XXXXXXXX9012');
    expect(buildBankDetails({ accountHolder: '  ' })).toEqual({ ok: true, value: null });
    expect(buildBankDetails(null)).toEqual({ ok: true, value: null });
  });

  it('refuses a bad account number, IFSC or UPI ID', () => {
    for (const input of [
      { accountNumber: '12ab' },
      { ifsc: 'HDFC1234567' },
      { upiId: 'no-at-sign' },
    ]) {
      const built = buildBankDetails(input);
      expect(built.ok).toBe(false);
      if (!built.ok) expect(built.error.code).toBe('PURCHASING_INVALID_BANK_DETAILS');
    }
  });
});

describe('vendor', () => {
  it('creates a registered vendor whose state and PAN follow the GSTIN', () => {
    const vendor = aVendor({ gstTreatment: 'registered', gstin: GSTIN, stateCode: '07' });
    expect(vendor).toMatchObject({
      organizationId: FIXTURE_ORG,
      name: 'Sharma Traders',
      gstin: GSTIN,
      pan: 'AAPFU0939F',
      stateCode: '27',
      paymentTermsDays: 30,
      archivedAt: null,
      version: 1,
    });
    expect(chargesGst(vendor)).toBe(true);
  });

  it('requires a valid GSTIN for registered vendors and none for the others', () => {
    const missing = createVendor({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      fields: { name: 'No Tax Id', gstTreatment: 'registered' },
      now: FIXTURE_NOW,
    });
    expect(!missing.ok && missing.error.code).toBe('PURCHASING_INVALID_GSTIN');
    const stray = createVendor({
      id: fixtureId(),
      organizationId: FIXTURE_ORG,
      fields: { name: 'Small Shop', gstTreatment: 'unregistered', gstin: GSTIN },
      now: FIXTURE_NOW,
    });
    expect(!stray.ok && stray.error.code).toBe('PURCHASING_INVALID_GSTIN');
  });

  it('keeps a state code for unregistered vendors but not for overseas ones', () => {
    expect(aVendor({ gstTreatment: 'unregistered', stateCode: '29' }).stateCode).toBe('29');
    expect(aVendor({ gstTreatment: 'overseas', stateCode: '29' }).stateCode).toBeNull();
    expect(chargesGst(aVendor({ gstTreatment: 'composition', stateCode: '27' }))).toBe(false);
  });

  it('validates name, contact, address and terms', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: 'X' }, 'name'],
      [{ email: 'not-an-email' }, 'email'],
      [{ phone: 'abc' }, 'phone'],
      [{ address: { pincode: '0123' } }, 'address.pincode'],
      [{ paymentTermsDays: 400 }, 'paymentTermsDays'],
      [{ gstTreatment: 'unregistered', stateCode: '99' }, 'stateCode'],
      [{ pan: 'BAD' }, 'pan'],
    ];
    for (const [fields, field] of cases) {
      const created = createVendor({
        id: fixtureId(),
        organizationId: FIXTURE_ORG,
        fields: { name: 'Valid Name', ...fields },
        now: FIXTURE_NOW,
      });
      expect(created.ok).toBe(false);
      if (!created.ok) expect(created.error.details).toMatchObject({ field });
    }
  });

  it('updates only the given fields and refuses edits of archived vendors', () => {
    const vendor = aVendor({ email: 'a@example.com', address: { city: 'Pune' } });
    const later = new Date(FIXTURE_NOW.getTime() + 1000);
    const updated = updateVendor(
      vendor,
      { phone: '+91 98765 43210', address: { pincode: '411001' } },
      later,
    );
    expect(updated.ok && updated.value).toMatchObject({
      email: 'a@example.com',
      phone: '+91 98765 43210',
      address: { city: 'Pune', pincode: '411001', country: 'IN' },
      updatedAt: later,
    });
    const archived = archiveVendor(vendor, later);
    expect(archived.archivedAt).toEqual(later);
    expect(archiveVendor(archived, new Date())).toBe(archived);
    const refused = updateVendor(archived, { name: 'New Name' }, later);
    expect(!refused.ok && refused.error.code).toBe('PURCHASING_VENDOR_ARCHIVED');
    expect(requireActiveVendor(archived, archived.id).ok).toBe(false);
    expect(requireActiveVendor(null, 'x').ok).toBe(false);
    expect(requireActiveVendor(vendor, vendor.id).ok).toBe(true);
  });

  it('computes the due date from the payment terms', () => {
    const vendor = aVendor({ paymentTermsDays: 15 });
    expect(dueDateFor(vendor, FIXTURE_NOW).toISOString()).toBe('2026-04-25T06:30:00.000Z');
    expect(dueDateFor({ paymentTermsDays: 0 }, FIXTURE_NOW)).toEqual(FIXTURE_NOW);
  });
});
