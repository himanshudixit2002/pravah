import { encodeCursor } from '@pravah/kernel';
import { createDeepLinkConfig } from '@/lib/deeplinks';
import { isIsoDate, parseInvoiceToken, parseScannedCode } from './scan-payload';

const config = createDeepLinkConfig('https://pravah.in');
const ORG = '11111111-1111-4111-8111-111111111111';
const INVOICE = '22222222-2222-4222-8222-222222222222';
const SIGNATURE = 'a'.repeat(64);

function token(claims: Record<string, unknown>, signature = SIGNATURE): string {
  return `${encodeCursor(claims)}.${signature}`;
}

const valid = token({ v: 1, o: ORG, i: INVOICE, t: '125000', d: '2026-10-20' });

describe('parseScannedCode', () => {
  it('reads a bare invoice token: business, invoice, total in paise and date', () => {
    expect(parseScannedCode(valid, config)).toEqual({
      kind: 'invoice',
      token: valid,
      organizationId: ORG,
      invoiceId: INVOICE,
      total: { amount: '125000', currency: 'INR' },
      issueDate: '2026-10-20',
    });
  });

  it('reads the token at the end of the printed /q/ link, ignoring query and fragment', () => {
    const scanned = parseScannedCode(`https://pravah.in/q/${valid}?utm=receipt#top`, config);

    expect(scanned).toMatchObject({ kind: 'invoice', token: valid, invoiceId: INVOICE });
  });

  it('lower-cases ids and trims surrounding whitespace from a paste', () => {
    const upper = token({ v: 1, o: ORG.toUpperCase(), i: INVOICE.toUpperCase(), t: '1', d: '2026-01-31' });

    expect(parseScannedCode(`  ${upper}\n`, config)).toMatchObject({
      organizationId: ORG,
      invoiceId: INVOICE,
    });
  });

  it('rejects damaged invoice codes instead of sending them to the server', () => {
    const cases = [
      token({ v: 2, o: ORG, i: INVOICE, t: '100', d: '2026-10-20' }),
      token({ v: 1, o: 'not-a-uuid', i: INVOICE, t: '100', d: '2026-10-20' }),
      token({ v: 1, o: ORG, i: INVOICE, t: '-100', d: '2026-10-20' }),
      token({ v: 1, o: ORG, i: INVOICE, t: '100', d: '2026-02-30' }),
      token({ v: 1, o: ORG, i: INVOICE, t: '100', d: '2026-10-20' }, 'z'.repeat(64)),
      token({ v: 1, o: ORG, i: INVOICE, t: '100', d: '2026-10-20' }, 'a'.repeat(63)),
      `https://pravah.in/q/${valid.slice(0, 20)}`,
    ];
    for (const scanned of cases) {
      expect(parseScannedCode(scanned, config)).toEqual({
        kind: 'unsupported',
        reason: 'malformedInvoice',
      });
    }
  });

  it('opens public and customer Pravah links, never business ones', () => {
    expect(parseScannedCode('https://pravah.in/b/chai-point', config)).toEqual({
      kind: 'link',
      target: { kind: 'storefront', slug: 'chai-point' },
    });
    expect(parseScannedCode(`pravah://wallet/vouchers/${INVOICE}`, config)).toEqual({
      kind: 'link',
      target: { kind: 'voucher', voucherId: INVOICE },
    });
    expect(parseScannedCode(`https://pravah.in/business/${ORG}/claims/${INVOICE}`, config)).toEqual(
      { kind: 'unsupported', reason: 'businessLink' },
    );
  });

  it('calls everything else foreign or empty', () => {
    expect(parseScannedCode('8901234567890', config)).toEqual({
      kind: 'unsupported',
      reason: 'foreign',
    });
    expect(parseScannedCode('https://example.com/b/chai-point', config)).toEqual({
      kind: 'unsupported',
      reason: 'foreign',
    });
    expect(parseScannedCode('   ', config)).toEqual({ kind: 'unsupported', reason: 'empty' });
    expect(parseScannedCode('x'.repeat(5000), config)).toEqual({
      kind: 'unsupported',
      reason: 'empty',
    });
  });
});

describe('parseInvoiceToken', () => {
  it('needs exactly one signature after the last dot', () => {
    expect(parseInvoiceToken(SIGNATURE)).toBeNull();
    expect(parseInvoiceToken(`.${SIGNATURE}`)).toBeNull();
    expect(parseInvoiceToken(valid)).not.toBeNull();
  });
});

describe('isIsoDate', () => {
  it('accepts real calendar dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('2026-1-5')).toBe(false);
    expect(isIsoDate(20261020)).toBe(false);
  });
});
