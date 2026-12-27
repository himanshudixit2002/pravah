import { classifyScan, type ScanParsers } from './scan-classifier';

const ORG = '7b0f3c1e-4a8e-4d3b-9a51-0c7a2f6d9e10';
const OTHER = '11111111-2222-4333-8444-555555555555';

const parsers: ScanParsers = {
  voucherCodeFromQr: (scanned) => (scanned.startsWith('PV1.') ? scanned.slice(4) : null),
  invoiceFromQr: (scanned) => {
    const match = /\/q\/(?<org>[^.]+)\.(?<invoice>.+)$/.exec(scanned);
    return match?.groups?.org === undefined || match.groups.invoice === undefined
      ? null
      : { organizationId: match.groups.org, invoiceId: match.groups.invoice };
  },
  organizationId: ORG,
};

describe('classifyScan', () => {
  it('redeems a customer voucher QR', () => {
    expect(classifyScan(' PV1.GOLD7XK2 ', parsers)).toEqual({ kind: 'voucher', code: 'GOLD7XK2' });
  });

  it("opens an invoice of this business and refuses another business's", () => {
    expect(classifyScan(`https://pravah.in/q/${ORG.toUpperCase()}.inv-42`, parsers)).toEqual({
      kind: 'invoice',
      invoiceId: 'inv-42',
    });
    expect(classifyScan(`https://pravah.in/q/${OTHER}.inv-9`, parsers)).toEqual({
      kind: 'foreignInvoice',
    });
  });

  it('looks anything else up as a product barcode', () => {
    expect(classifyScan('8901234567890', parsers)).toEqual({
      kind: 'product',
      code: '8901234567890',
    });
  });

  it('treats every code as a product while rewards and sales are not connected', () => {
    const offline: ScanParsers = {
      voucherCodeFromQr: null,
      invoiceFromQr: null,
      organizationId: ORG,
    };

    expect(classifyScan('PV1.GOLD7XK2', offline)).toEqual({
      kind: 'product',
      code: 'PV1.GOLD7XK2',
    });
  });
});
