import {
  CommonErrors,
  Money,
  err,
  ok,
  type BranchId,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Quantity,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type IsoDate } from './dates';
import { SalesErrors } from './errors';
import { type CreditNoteId, type InvoiceId } from './ids';
import { type Invoice } from './invoice';
import { type LineTax, type PricedLine, type SupplyType } from './line';
import { payableOf } from './pricing';
import { type BreakupRow } from './tax-computation';

/** One line of a credit note: a return of goods, a price adjustment, or the rounding residue. */
export interface CreditNoteLine {
  readonly id: string;
  readonly lineNo: number;
  readonly kind: 'return' | 'adjustment' | 'rounding';
  readonly invoiceLineId: string | null;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly description: string;
  readonly hsnSac: string | null;
  /** Returned quantity (returns only). */
  readonly quantity: Quantity | null;
  readonly supplyType: SupplyType;
  readonly taxable: Money;
  readonly taxes: readonly LineTax[];
  readonly tax: Money;
  readonly total: Money;
  /** Returned goods go back to stock (`inventory_return` inside the credit-note transaction). */
  readonly restock: boolean;
}

export interface CreditNoteProps {
  readonly id: CreditNoteId;
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly invoiceNumber: string;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId | null;
  readonly reason: string;
  readonly reverseCharge: boolean;
  readonly currency: string;
  readonly lines: readonly CreditNoteLine[];
  /** Taxable value credited (the event's `subtotal`). */
  readonly subtotal: Money;
  readonly taxTotal: Money;
  /** What the credit takes off the invoice: taxable + tax (taxable only under reverse charge). */
  readonly total: Money;
  readonly breakup: readonly BreakupRow[];
  readonly issuedAt: Date | null;
  readonly issueDate: IsoDate | null;
  readonly createdAt: Date;
  readonly createdBy: UserId | null;
}

export interface ReturnRequest {
  readonly invoiceLineId: string;
  readonly quantity: Quantity;
  readonly restock: boolean;
}

export interface AdjustmentRequest {
  readonly invoiceLineId: string;
  /** Taxable value taken off the line (a post-supply price reduction). */
  readonly taxable: Money;
  readonly description: string | null;
}

/** What earlier credit notes already took from one invoice line. */
export interface LineCredit {
  readonly quantity: bigint;
  readonly taxable: Money;
  readonly taxes: ReadonlyMap<string, Money>;
}

export interface CreditNotePlanInput {
  readonly id: CreditNoteId;
  readonly invoice: Invoice;
  readonly reason: string;
  readonly returns: readonly ReturnRequest[];
  readonly adjustments: readonly AdjustmentRequest[];
  readonly previous: ReadonlyMap<string, LineCredit>;
  readonly newLineId: () => string;
  readonly now: Date;
  readonly actorId: UserId | null;
}

const taxKey = (t: Pick<LineTax, 'taxType' | 'ratePercent'>) => `${t.taxType}|${t.ratePercent}`;

function share(amount: Money, numerator: bigint, denominator: bigint): Money {
  return denominator === 0n ? amount.subtract(amount) : amount.multiplyRational(numerator, denominator);
}

/**
 * Credits part of one invoice line in proportion to `fraction`; the last credit of a line takes the
 * exact remainder of its taxable value and of every tax component, so a line returned in pieces
 * credits exactly what was charged (GST credit equals tax charged on the returned part).
 */
function creditOf(
  line: PricedLine,
  prior: LineCredit | undefined,
  taxable: Money,
  isFinal: boolean,
): { taxable: Money; taxes: LineTax[] } {
  const priorTaxable = prior?.taxable ?? line.taxable.subtract(line.taxable);
  const credited = isFinal ? line.taxable.subtract(priorTaxable) : taxable;
  const taxes = line.taxes.map((t) => {
    const before = prior?.taxes.get(taxKey(t)) ?? t.amount.subtract(t.amount);
    const amount = isFinal
      ? t.amount.subtract(before)
      : share(t.amount, credited.amount, line.taxable.amount);
    return { ...t, amount };
  });
  return { taxable: credited, taxes };
}

/** Groups line taxes into breakup rows by (head, exact rate), like the invoice breakup. */
export function breakupOf(lines: readonly { taxable: Money; taxes: readonly LineTax[] }[], currency: string): BreakupRow[] {
  const rows = new Map<string, BreakupRow>();
  for (const line of lines) {
    for (const t of line.taxes) {
      const key = taxKey(t);
      const prev = rows.get(key);
      rows.set(key, {
        taxType: t.taxType,
        rateBasisPoints: t.rateBasisPoints,
        ratePercent: t.ratePercent,
        taxable: (prev?.taxable ?? Money.zero(currency)).add(line.taxable),
        tax: (prev?.tax ?? Money.zero(currency)).add(t.amount),
      });
    }
  }
  return [...rows.values()];
}

/**
 * Plans a credit note against an issued invoice: validates every requested line against what is
 * left to return or adjust, prices each credit from the invoice line itself, adds the rounding
 * residue when the invoice becomes fully credited, and enforces the cap (invoice total less earlier
 * credits and write-offs; the unrounded total when the invoice was rounded down).
 */
export function planCreditNote(input: CreditNotePlanInput): Result<CreditNoteProps, DomainError> {
  const invoice = input.invoice.snapshot();
  if (!input.invoice.isOpen()) return err(SalesErrors.InvoiceNotOpen({ status: invoice.status }));
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    return err(CommonErrors.ValidationFailed({ field: 'reason', reason: '3-500 characters' }));
  }
  if (input.returns.length + input.adjustments.length === 0) return err(SalesErrors.InvoiceEmpty());
  const currency = invoice.currency;
  const zero = Money.zero(currency);
  const byId = new Map(invoice.lines.map((l) => [l.id, l]));
  const used = new Map<string, { quantity: bigint; taxable: Money }>();
  const lines: CreditNoteLine[] = [];
  const bad = (invoiceLineId: string, reason: string) =>
    err(SalesErrors.CreditNoteLineInvalid({ invoiceLineId, reason }));
  const requests = [
    ...input.returns.map((r) => ({ kind: 'return' as const, ...r })),
    ...input.adjustments.map((a) => ({ kind: 'adjustment' as const, ...a })),
  ];
  for (const req of requests) {
    const line = byId.get(req.invoiceLineId);
    if (line === undefined) return bad(req.invoiceLineId, 'not a line of this invoice');
    if (used.has(line.id)) return bad(line.id, 'one entry per invoice line');
    const prior = input.previous.get(line.id);
    const sofar = { quantity: prior?.quantity ?? 0n, taxable: prior?.taxable ?? zero };
    let taxable: Money;
    let quantity: Quantity | null = null;
    if (req.kind === 'return') {
      if (req.quantity.unit !== line.quantity.unit || !req.quantity.isPositive()) {
        return bad(line.id, 'quantity must be positive, in the line unit');
      }
      const left = line.quantity.scaled - sofar.quantity;
      if (req.quantity.scaled > left) return bad(line.id, 'more than is left to return');
      quantity = req.quantity;
      taxable = share(line.taxable, req.quantity.scaled, line.quantity.scaled);
    } else {
      if (!req.taxable.isPositive() || req.taxable.currency.code !== currency) {
        return bad(line.id, 'adjustment must be a positive amount');
      }
      taxable = req.taxable;
    }
    const remainingTaxable = line.taxable.subtract(sofar.taxable);
    if (taxable.greaterThan(remainingTaxable)) return bad(line.id, 'more than is left to credit');
    const isFinal =
      taxable.equals(remainingTaxable) ||
      (quantity !== null && quantity.scaled === line.quantity.scaled - sofar.quantity);
    const credit = creditOf(line, prior, taxable, isFinal);
    used.set(line.id, {
      quantity: sofar.quantity + (quantity?.scaled ?? 0n),
      taxable: sofar.taxable.add(credit.taxable),
    });
    const tax = Money.sum(credit.taxes.map((t) => t.amount), currency);
    lines.push({
      id: input.newLineId(),
      lineNo: lines.length + 1,
      kind: req.kind,
      invoiceLineId: line.id,
      productId: line.productId,
      variantId: line.variantId,
      description:
        req.kind === 'adjustment' && req.description !== null ? req.description : line.description,
      hsnSac: line.hsnSac,
      quantity,
      supplyType: line.supplyType,
      taxable: credit.taxable,
      taxes: credit.taxes,
      tax,
      total: credit.taxable.add(tax),
      restock: req.kind === 'return' ? req.restock : false,
    });
  }
  const payable = (l: { taxable: Money; total: Money }) => payableOf(l, invoice.reverseCharge);
  let total = Money.sum(lines.map(payable), currency);
  const fullyCredited = invoice.lines.every((l) => {
    const u = used.get(l.id);
    const credited = u?.taxable ?? input.previous.get(l.id)?.taxable ?? zero;
    return credited.equals(l.taxable);
  });
  if (fullyCredited && invoice.totals.roundOff.isPositive()) {
    const residue = invoice.totals.roundOff;
    lines.push({
      id: input.newLineId(),
      lineNo: lines.length + 1,
      kind: 'rounding',
      invoiceLineId: null,
      productId: null,
      variantId: null,
      description: 'Rounding adjustment',
      hsnSac: null,
      quantity: null,
      supplyType: 'non_gst',
      taxable: residue,
      taxes: [{ taxType: 'NONE', rateBasisPoints: 0n, ratePercent: '0', amount: zero }],
      tax: zero,
      total: residue,
    restock: false,
    });
    total = total.add(residue);
  }
  const ceiling = input.invoice.creditCapacity();
  if (total.greaterThan(ceiling)) {
    return err(SalesErrors.CreditNoteExceedsInvoice({ capacity: ceiling.toJSON() }));
  }
  return ok({
    id: input.id,
    organizationId: invoice.organizationId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.number ?? '',
    number: null,
    fiscalYear: null,
    branchId: invoice.branchId,
    customerId: invoice.customerId,
    reason,
    reverseCharge: invoice.reverseCharge,
    currency,
    lines,
    subtotal: Money.sum(lines.map((l) => l.taxable), currency),
    taxTotal: Money.sum(lines.map((l) => l.tax), currency),
    total,
    breakup: breakupOf(lines, currency),
    issuedAt: null,
    issueDate: null,
    createdAt: input.now,
    createdBy: input.actorId,
  });
}

/** Folds earlier credit note lines into what each invoice line already gave back. */
export function priorCredits(lines: readonly CreditNoteLine[], currency: string): Map<string, LineCredit> {
  const out = new Map<string, { quantity: bigint; taxable: Money; taxes: Map<string, Money> }>();
  for (const l of lines) {
    if (l.invoiceLineId === null) continue;
    const prev = out.get(l.invoiceLineId) ?? {
      quantity: 0n,
      taxable: Money.zero(currency),
      taxes: new Map<string, Money>(),
    };
    for (const t of l.taxes) {
      prev.taxes.set(taxKey(t), (prev.taxes.get(taxKey(t)) ?? Money.zero(currency)).add(t.amount));
    }
    out.set(l.invoiceLineId, {
      quantity: prev.quantity + (l.quantity?.scaled ?? 0n),
      taxable: prev.taxable.add(l.taxable),
      taxes: prev.taxes,
    });
  }
  return out;
}

/** An issued credit note: immutable once numbered (corrections are new documents). */
export class CreditNote {
  private constructor(private props: CreditNoteProps) {}

  static plan(input: CreditNotePlanInput): Result<CreditNote, DomainError> {
    const planned = planCreditNote(input);
    return planned.ok ? ok(new CreditNote(planned.value)) : planned;
  }

  static rehydrate(props: CreditNoteProps): CreditNote {
    return new CreditNote({ ...props });
  }

  get id(): CreditNoteId {
    return this.props.id;
  }

  get total(): Money {
    return this.props.total;
  }

  snapshot(): CreditNoteProps {
    return { ...this.props };
  }

  /** Lines whose goods go back to stock, as inventory return lines. */
  restockLines(): { variantId: string | null; productId: string | null; quantity: Quantity }[] {
    return this.props.lines.flatMap((l) =>
      l.restock && l.quantity !== null && (l.variantId !== null || l.productId !== null)
        ? [{ variantId: l.variantId, productId: l.productId, quantity: l.quantity }]
        : [],
    );
  }

  markIssued(number: string, fiscalYear: string, issuedAt: Date, issueDate: IsoDate): void {
    this.props = { ...this.props, number, fiscalYear, issuedAt, issueDate };
  }
}
