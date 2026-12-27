import {
  Money,
  Quantity,
  asId,
  divideRounded,
  ok,
  type BranchId,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type CustomerSnapshot } from '../customer-snapshot';
import { type Discount } from '../discount';
import { Invoice, type InvoiceSource } from '../invoice';
import { type LineInput, type LineTax } from '../line';
import { finishPricing, prepareLines, taxRequestLines, type PricedDocument } from '../pricing';
import { type TaxComputation, type TaxRequest } from '../tax-computation';

/**
 * Deterministic fixtures for domain tests and for other modules' tests. `simpleGst` is a small,
 * exclusive-price GST engine (CGST+SGST or IGST, line rounding, rupee round-off): the real
 * `IndianGstCalculator` is exercised by the application tests through the `TaxEngine` adapter.
 */
export const FIXTURE_ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as OrganizationId;
export const FIXTURE_OTHER_ORG = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') as OrganizationId;
export const FIXTURE_BRANCH = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as BranchId;
export const FIXTURE_CUSTOMER = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001') as CustomerId;
export const FIXTURE_ACTOR = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const FIXTURE_NOW = new Date('2026-04-10T05:30:00.000Z');

export const FIXTURE_BUYER: CustomerSnapshot = {
  name: 'Asha Traders',
  phone: '+919876543210',
  email: 'asha@example.com',
  gstin: null,
  address: { line1: '12 MG Road', line2: null, city: 'Pune', stateCode: '27', pincode: '411001', country: 'IN' },
};

const inr = (minor: bigint | number) => Money.of(minor, 'INR');

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A stable line UUID from a short name, so tests can write `lid('a')`. */
export function lid(name: string): string {
  if (UUID_LIKE.test(name)) return name;
  const hex = [...name]
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 12)
    .padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

export function aLine(overrides: Partial<LineInput> & { id: string }): LineInput {
  return {
    productId: null,
    variantId: null,
    categoryId: null,
    description: `Item ${overrides.id}`,
    hsnSac: null,
    quantity: Quantity.of(1, 'pcs'),
    unitPrice: inr(10_000),
    priceIncludesTax: false,
    discount: null,
    taxRateBasisPoints: 1800n,
    cessBasisPoints: 0n,
    supplyType: 'taxable',
    snapshot: null,
    batchId: null,
    ...overrides,
    id: lid(overrides.id),
  };
}

function rateString(bp: bigint, divisor: bigint): string {
  const scaled = (bp * 1000n) / divisor;
  const whole = scaled / 100_000n;
  const frac = (scaled % 100_000n).toString().padStart(5, '0').replace(/0+$/, '');
  return frac.length === 0 ? whole.toString() : `${whole}.${frac}`;
}

/** Exclusive prices only; each head rounded half-up per line. */
export function simpleGst(request: TaxRequest): Result<TaxComputation, DomainError> {
  const inter = request.supplierStateCode !== request.placeOfSupplyStateCode;
  const lines = request.lines.map((l) => {
    const zero = Money.zero(l.amount.currency);
    const untaxed = request.isComposition || l.supplyType !== 'taxable';
    const heads: { type: LineTax['taxType']; divisor: bigint }[] = untaxed
      ? [{ type: 'NONE', divisor: 1n }]
      : inter
        ? [{ type: 'IGST', divisor: 1n }]
        : [
            { type: 'CGST', divisor: 2n },
            { type: 'SGST', divisor: 2n },
          ];
    const taxes: LineTax[] = heads.map((h) => {
      const bp = untaxed ? 0n : l.rateBasisPoints;
      return {
        taxType: h.type,
        rateBasisPoints: bp / h.divisor,
        ratePercent: rateString(bp, h.divisor),
        amount: untaxed ? zero : Money.of(divideRounded(l.amount.amount * bp, 10_000n * h.divisor, 'HALF_UP'), l.amount.currency),
      };
    });
    const tax = Money.sum(
      taxes.map((t) => t.amount),
      l.amount.currency,
    );
    return { lineId: l.lineId, taxable: l.amount, taxes, tax, total: l.amount.add(tax) };
  });
  const currency = request.lines[0]?.amount.currency.code ?? 'INR';
  const rows = new Map<string, TaxComputation['breakup'][number]>();
  for (const l of lines) {
    for (const t of l.taxes) {
      const key = `${t.taxType}|${t.ratePercent}`;
      const prev = rows.get(key);
      rows.set(key, {
        taxType: t.taxType,
        rateBasisPoints: t.rateBasisPoints,
        ratePercent: t.ratePercent,
        taxable: (prev?.taxable ?? Money.zero(currency)).add(l.taxable),
        tax: (prev?.tax ?? Money.zero(currency)).add(t.amount),
      });
    }
  }
  const taxableTotal = Money.sum(
    lines.map((l) => l.taxable),
    currency,
  );
  const taxTotal = Money.sum(
    lines.map((l) => l.tax),
    currency,
  );
  const subtotal = request.reverseCharge ? taxableTotal : taxableTotal.add(taxTotal);
  const grandTotal = request.roundTotal ? subtotal.roundToMajor() : subtotal;
  return ok({
    documentKind: request.isComposition ? 'bill_of_supply' : 'tax_invoice',
    isInterState: inter,
    lines,
    breakup: [...rows.values()],
    taxableTotal,
    taxTotal,
    roundOff: grandTotal.subtract(subtotal),
    grandTotal,
    amountInWords: `Rupees ${grandTotal.toMajorString()} Only`,
  });
}

export interface PriceOptions {
  readonly billDiscount?: Discount | null;
  readonly extraDiscounts?: readonly Money[];
  readonly placeOfSupply?: string;
  readonly reverseCharge?: boolean;
  readonly roundTotal?: boolean;
}

/** Prices lines with `simpleGst` (supplier state 27). Throws on invalid fixtures. */
export function priceFixture(lines: readonly LineInput[], options: PriceOptions = {}): PricedDocument {
  const prepared = prepareLines({
    lines,
    billDiscount: options.billDiscount ?? null,
    extraDiscounts: options.extraDiscounts ?? [],
    currency: 'INR',
  });
  if (!prepared.ok) throw new Error(prepared.error.toString());
  const computed = simpleGst({
    supplierStateCode: '27',
    placeOfSupplyStateCode: options.placeOfSupply ?? '27',
    isComposition: false,
    reverseCharge: options.reverseCharge ?? false,
    rounding: 'line',
    roundTotal: options.roundTotal ?? true,
    lines: taxRequestLines(prepared.value),
  });
  if (!computed.ok) throw new Error(computed.error.toString());
  const priced = finishPricing(prepared.value, computed.value, options.reverseCharge ?? false, 'INR');
  if (!priced.ok) throw new Error(priced.error.toString());
  return priced.value;
}

export function aDraftInvoice(
  input: {
    id?: string;
    lines?: readonly LineInput[];
    options?: PriceOptions;
    customerId?: CustomerId | null;
    paymentTermsDays?: number | null;
    isProforma?: boolean;
    source?: InvoiceSource;
  } = {},
): Invoice {
  const lines = input.lines ?? [aLine({ id: 'l1' })];
  const options = input.options ?? {};
  const created = Invoice.createDraft({
    id: asId<'InvoiceId'>(input.id ?? '11111111-1111-4111-8111-111111111111'),
    organizationId: FIXTURE_ORG,
    branchId: FIXTURE_BRANCH,
    customerId: input.customerId === undefined ? FIXTURE_CUSTOMER : input.customerId,
    customer: FIXTURE_BUYER,
    placeOfSupplyStateCode: options.placeOfSupply ?? '27',
    supplierStateCode: '27',
    reverseCharge: options.reverseCharge ?? false,
    roundingPolicy: 'line',
    priced: priceFixture(lines, options),
    billDiscount: options.billDiscount ?? null,
    paymentTermsDays: input.paymentTermsDays === undefined ? 30 : input.paymentTermsDays,
    notes: null,
    terms: null,
    appliedRewards: [],
    currency: 'INR',
    isProforma: input.isProforma ?? false,
    source: input.source ?? { type: 'manual', id: null, period: null },
    now: FIXTURE_NOW,
    actorId: FIXTURE_ACTOR,
  });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

/** A draft issued with a fixed number and fingerprint. */
export function anIssuedInvoice(input: Parameters<typeof aDraftInvoice>[0] = {}): Invoice {
  const invoice = aDraftInvoice(input);
  const issued = invoice.markIssued({
    number: 'INV/2026-27/0001',
    fiscalYear: '2026-27',
    issuedAt: FIXTURE_NOW,
    issueDate: '2026-04-10',
    fingerprint: 'f'.repeat(64),
  });
  if (!issued.ok) throw new Error(issued.error.toString());
  return invoice;
}

export { inr };
