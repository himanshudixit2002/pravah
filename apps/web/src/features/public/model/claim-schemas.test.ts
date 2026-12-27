import { describe, expect, it } from 'vitest';
import {
  QrClaimSchema,
  invoiceClaimSchema,
  isoDateIn,
  parseClaimParams,
  uploadClaimSchema,
} from './claim-schemas';

const TODAY = '2026-10-26';
const valid = {
  businessSlug: 'chai-point',
  invoiceNumber: 'INV/2026/0042',
  amountMinor: '125000',
  invoiceDate: '2026-10-20',
};

function codesOf(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}:${issue.message}`);
}

describe('invoice claim schema', () => {
  const schema = invoiceClaimSchema(TODAY);

  it('accepts a complete claim and normalises the business slug', () => {
    const parsed = schema.parse({ ...valid, businessSlug: ' Chai-Point ' });
    expect(parsed).toEqual({ ...valid, businessSlug: 'chai-point' });
  });

  it('reports a stable code per wrong field', () => {
    const result = schema.safeParse({ businessSlug: '', invoiceNumber: '', amountMinor: '', invoiceDate: '' });
    expect(codesOf(result)).toEqual(
      expect.arrayContaining([
        'businessSlug:BUSINESS_REQUIRED',
        'invoiceNumber:INVOICE_NUMBER_REQUIRED',
        'amountMinor:AMOUNT_REQUIRED',
        'invoiceDate:DATE_REQUIRED',
      ]),
    );
  });

  it('rejects invoice numbers with spaces or symbols', () => {
    expect(codesOf(schema.safeParse({ ...valid, invoiceNumber: 'INV 42' }))).toEqual([
      'invoiceNumber:INVOICE_NUMBER_INVALID',
    ]);
  });

  it('rejects zero, negative, fractional and absurd amounts', () => {
    for (const amountMinor of ['0', '-5', '12.5', '100000000000']) {
      expect(codesOf(schema.safeParse({ ...valid, amountMinor }))).toEqual(['amountMinor:AMOUNT_INVALID']);
    }
    expect(codesOf(schema.safeParse({ ...valid, amountMinor: null }))).toEqual(['amountMinor:AMOUNT_REQUIRED']);
  });

  it('rejects impossible, future and stale dates', () => {
    expect(codesOf(schema.safeParse({ ...valid, invoiceDate: '2026-02-30' }))).toEqual([
      'invoiceDate:DATE_INVALID',
    ]);
    expect(codesOf(schema.safeParse({ ...valid, invoiceDate: '2026-10-27' }))).toEqual([
      'invoiceDate:DATE_IN_FUTURE',
    ]);
    expect(codesOf(schema.safeParse({ ...valid, invoiceDate: '2025-10-25' }))).toEqual([
      'invoiceDate:DATE_TOO_OLD',
    ]);
    expect(schema.safeParse({ ...valid, invoiceDate: TODAY }).success).toBe(true);
  });

  it('refuses a malformed "today"', () => {
    expect(() => invoiceClaimSchema('26/10/2026')).toThrow(RangeError);
  });
});

describe('upload claim schema', () => {
  const schema = uploadClaimSchema(TODAY);
  const file = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

  it('needs at least one file and a CAPTCHA token', () => {
    expect(codesOf(schema.safeParse({ ...valid, fileIds: [], captchaToken: '' }))).toEqual(
      expect.arrayContaining(['fileIds:FILE_REQUIRED', 'captchaToken:CAPTCHA_REQUIRED']),
    );
    expect(schema.safeParse({ ...valid, fileIds: [file], captchaToken: 'token' }).success).toBe(true);
  });

  it('caps the number of files', () => {
    expect(codesOf(schema.safeParse({ ...valid, fileIds: Array(6).fill(file), captchaToken: 't' }))).toEqual([
      'fileIds:TOO_MANY_FILES',
    ]);
  });
});

describe('QR claims and the claim page URL', () => {
  it('needs a scanned or pasted payload', () => {
    expect(QrClaimSchema.safeParse({ payload: '  ' }).success).toBe(false);
    expect(QrClaimSchema.parse({ payload: ' pravah:inv:abc ' })).toEqual({ payload: 'pravah:inv:abc' });
  });

  it('reads the method and business from the URL, defaulting to the QR route', () => {
    expect(parseClaimParams({ method: 'invoice', business: 'Chai-Point' })).toEqual({
      method: 'invoice',
      businessSlug: 'chai-point',
    });
    expect(parseClaimParams({ method: 'fax', business: '<script>' })).toEqual({ method: 'qr', businessSlug: null });
  });

  it("computes the claimant's date in their time zone", () => {
    expect(isoDateIn(new Date('2026-10-26T20:00:00Z'), 'Asia/Kolkata')).toBe('2026-10-27');
    expect(isoDateIn(new Date('2026-10-26T20:00:00Z'), 'UTC')).toBe('2026-10-26');
  });
});
