import { type EventPayload } from '@pravah/events';

/**
 * Event payload builders shared by the domain, application and adapter tests. Amounts are paise strings
 * exactly as the sales and purchasing modules publish them.
 */
export const FIXTURE_ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const FIXTURE_CUSTOMER = 'cccccccc-0000-4000-8000-000000000001';
export const FIXTURE_VENDOR = 'dddddddd-0000-4000-8000-000000000001';
export const FIXTURE_INVOICE = '11111111-1111-4111-8111-111111111111';
export const FIXTURE_CREDIT_NOTE = '22222222-2222-4222-8222-222222222222';
export const FIXTURE_BILL = '33333333-3333-4333-8333-333333333333';
export const FIXTURE_LINE = '44444444-4444-4444-8444-444444444444';

export const inr = (amount: string | bigint | number) => ({
  amount: String(amount),
  currency: 'INR',
});

type Breakup = EventPayload<'InvoiceIssued'>['taxBreakup'];

/** Intra-state 18% on a taxable value: CGST 9% + SGST 9%. */
export function intraBreakup(taxable: bigint, rateBp = 1800n): Breakup {
  const half = (taxable * rateBp) / 20_000n;
  return [
    {
      taxType: 'CGST',
      rateBasisPoints: (rateBp / 2n).toString(),
      taxableAmount: inr(taxable),
      taxAmount: inr(half),
    },
    {
      taxType: 'SGST',
      rateBasisPoints: (rateBp / 2n).toString(),
      taxableAmount: inr(taxable),
      taxAmount: inr(half),
    },
  ];
}

export function interBreakup(taxable: bigint, rateBp = 1800n): Breakup {
  return [
    {
      taxType: 'IGST',
      rateBasisPoints: rateBp.toString(),
      taxableAmount: inr(taxable),
      taxAmount: inr((taxable * rateBp) / 10_000n),
    },
  ];
}

export interface InvoiceFixtureOptions {
  readonly invoiceId?: string;
  readonly invoiceNumber?: string;
  readonly customerId?: string | null;
  readonly issuedAt?: string;
  readonly placeOfSupplyStateCode?: string | null;
  readonly reverseCharge?: boolean;
  readonly taxable?: bigint;
  readonly rateBp?: bigint;
  readonly interState?: boolean;
  readonly taxBreakup?: Breakup;
  readonly lines?: EventPayload<'InvoiceIssued'>['lines'];
  readonly hsnSac?: string | null;
}

export function invoiceIssuedPayload(
  options: InvoiceFixtureOptions = {},
): EventPayload<'InvoiceIssued'> {
  const taxable = options.taxable ?? 100_000n;
  const rateBp = options.rateBp ?? 1800n;
  const breakup =
    options.taxBreakup ??
    (options.interState ? interBreakup(taxable, rateBp) : intraBreakup(taxable, rateBp));
  const tax = breakup.reduce((acc, b) => acc + BigInt(b.taxAmount.amount), 0n);
  const subtotal = taxable + tax;
  const grand = ((subtotal + 50n) / 100n) * 100n;
  return {
    organizationId: FIXTURE_ORG,
    branchId: null,
    invoiceId: options.invoiceId ?? FIXTURE_INVOICE,
    invoiceNumber: options.invoiceNumber ?? 'INV/2026-27/0001',
    customerId: options.customerId === undefined ? FIXTURE_CUSTOMER : options.customerId,
    issuedAt: options.issuedAt ?? '2026-04-15T10:30:00.000Z',
    dueAt: null,
    placeOfSupplyStateCode:
      options.placeOfSupplyStateCode === undefined
        ? options.interState
          ? '29'
          : '27'
        : options.placeOfSupplyStateCode,
    reverseCharge: options.reverseCharge ?? false,
    currency: 'INR',
    subtotal: inr(taxable),
    discountTotal: inr(0),
    taxTotal: inr(tax),
    roundOff: inr(grand - subtotal),
    grandTotal: inr(grand),
    taxBreakup: breakup,
    lines: options.lines ?? [
      {
        lineId: FIXTURE_LINE,
        productId: null,
        variantId: null,
        categoryId: null,
        description: 'Assam tea 500 g',
        hsnSac: options.hsnSac === undefined ? '0902' : options.hsnSac,
        quantity: { scaled: '2000', unit: 'pcs' },
        unitPrice: inr(taxable / 2n),
        discount: inr(0),
        taxableAmount: inr(taxable),
        taxAmount: inr(tax),
        total: inr(subtotal),
      },
    ],
    fingerprint: 'fp-1',
  };
}

export interface CreditNoteFixtureOptions {
  readonly creditNoteId?: string;
  readonly invoiceId?: string;
  readonly customerId?: string | null;
  readonly issuedAt?: string;
  readonly taxable?: bigint;
  readonly interState?: boolean;
  readonly taxBreakup?: Breakup;
}

export function creditNoteIssuedPayload(
  options: CreditNoteFixtureOptions = {},
): EventPayload<'CreditNoteIssued'> {
  const taxable = options.taxable ?? 10_000n;
  const breakup =
    options.taxBreakup ?? (options.interState ? interBreakup(taxable) : intraBreakup(taxable));
  const tax = breakup.reduce((acc, b) => acc + BigInt(b.taxAmount.amount), 0n);
  return {
    organizationId: FIXTURE_ORG,
    creditNoteId: options.creditNoteId ?? FIXTURE_CREDIT_NOTE,
    creditNoteNumber: 'CN/2026-27/0001',
    invoiceId: options.invoiceId ?? FIXTURE_INVOICE,
    customerId: options.customerId === undefined ? FIXTURE_CUSTOMER : options.customerId,
    reason: 'returned goods',
    subtotal: inr(taxable),
    taxTotal: inr(tax),
    total: inr(taxable + tax),
    taxBreakup: breakup,
    issuedAt: options.issuedAt ?? '2026-04-20T08:00:00.000Z',
  };
}

export interface VendorBillFixtureOptions {
  readonly billId?: string;
  readonly vendorId?: string;
  readonly billDate?: string;
  readonly taxable?: bigint;
  readonly interState?: boolean;
  readonly reverseCharge?: boolean;
  readonly taxBreakup?: Breakup;
}

export function vendorBillRecordedPayload(
  options: VendorBillFixtureOptions = {},
): EventPayload<'VendorBillRecorded'> {
  const taxable = options.taxable ?? 50_000n;
  const breakup =
    options.taxBreakup ?? (options.interState ? interBreakup(taxable) : intraBreakup(taxable));
  const tax = breakup.reduce((acc, b) => acc + BigInt(b.taxAmount.amount), 0n);
  return {
    organizationId: FIXTURE_ORG,
    billId: options.billId ?? FIXTURE_BILL,
    billNumber: 'VB-77',
    vendorId: options.vendorId ?? FIXTURE_VENDOR,
    billDate: options.billDate ?? '2026-04-10T06:00:00.000Z',
    dueAt: null,
    subtotal: inr(taxable),
    taxTotal: inr(tax),
    total: inr(taxable + tax),
    taxBreakup: breakup,
    lines: [
      {
        kind: 'inventory',
        productId: null,
        expenseCategoryKey: null,
        description: 'Tea leaves bulk',
        quantity: { scaled: '10000', unit: 'kg' },
        taxableAmount: inr(taxable),
        taxAmount: inr(tax),
      },
    ],
    reverseCharge: options.reverseCharge ?? false,
  };
}
