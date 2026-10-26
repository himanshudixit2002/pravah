import { type EventPayload } from '@pravah/events';
import { Money, asId, ok, type BranchId, type Result } from '@pravah/kernel';
import { compactLines, credit, debit, type JournalLineInput } from '../journal-line';
import { bankLedgerAccount, dateOf, moneyOf, type PostingContext, type PostingRule } from './types';

export const SALES_SOURCE_TYPES = {
  invoice: 'invoice',
  invoicePayment: 'invoice_payment',
  creditNote: 'credit_note',
} as const;

type TaxBreakup = EventPayload<'InvoiceIssued'>['taxBreakup'];

/** One line per tax type and rate, so GST reports can split CGST / SGST / IGST / cess. */
export function taxLines(
  breakup: TaxBreakup,
  context: PostingContext,
  side: 'credit' | 'debit',
): Result<JournalLineInput[]> {
  const lines: JournalLineInput[] = [];
  for (const tax of breakup) {
    const amount = moneyOf(tax.taxAmount);
    if (amount.isZero()) continue;
    const account = context.mapping.taxOutput(tax.taxType);
    if (!account.ok) return account;
    const extras = { taxType: tax.taxType, taxRateBasisPoints: BigInt(tax.rateBasisPoints) };
    lines.push(
      side === 'credit'
        ? credit(account.value, amount, extras)
        : debit(account.value, amount, extras),
    );
  }
  return ok(lines);
}

/**
 * Net sales: the lines' taxable values, which ADR-0012 defines as net of every pre-supply discount.
 * An invoice without lines (a summary document) falls back to subtotal minus discounts.
 */
export function netSalesOf(payload: EventPayload<'InvoiceIssued'>): Money {
  if (payload.lines.length === 0)
    return moneyOf(payload.subtotal).subtract(moneyOf(payload.discountTotal));
  return payload.lines.reduce(
    (sum, line) => sum.add(moneyOf(line.taxableAmount)),
    Money.zero(payload.currency),
  );
}

/**
 * Dr AR (grand total) / Cr Sales (net of discounts, ADR-0012) / Cr GST Output per type and rate /
 * Cr or Dr Rounding Off. Under reverse charge the recipient pays the tax, so the supplier books no
 * output tax (CGST Act s.9(3)). Totals that do not add up fail the posting (`ACCT_SOURCE_UNBALANCED`).
 */
export const invoiceIssuedRule: PostingRule<'InvoiceIssued'> = (event, context) => {
  const p = event.payload;
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  const sales = context.mapping.require('sales');
  if (!sales.ok) return sales;
  const rounding = context.mapping.require('rounding_off');
  if (!rounding.ok) return rounding;
  const taxes = p.reverseCharge ? ok([]) : taxLines(p.taxBreakup, context, 'credit');
  if (!taxes.ok) return taxes;
  const customer =
    p.customerId === null ? {} : { partyType: 'customer' as const, partyId: p.customerId };
  const branchId = p.branchId === null ? null : (asId<'BranchId'>(p.branchId) as BranchId);
  const netSales = netSalesOf(p);
  const lines = compactLines([
    debit(ar.value, moneyOf(p.grandTotal), customer),
    credit(sales.value, netSales, { branchId }),
    ...taxes.value,
    credit(rounding.value, moneyOf(p.roundOff)),
  ]);
  return ok({
    journalDate: dateOf(p.issuedAt, context.settings),
    narration: `Invoice ${p.invoiceNumber}`,
    sourceType: SALES_SOURCE_TYPES.invoice,
    sourceId: p.invoiceId,
    branchId,
    lines,
  });
};

/** Dr Bank or Cash (by method / bank account) / Cr AR. Sales on credit terms post nothing here. */
export const invoicePaymentRecordedRule: PostingRule<'InvoicePaymentRecorded'> = (
  event,
  context,
) => {
  const p = event.payload;
  if (p.method === 'credit') return ok(null);
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  const money =
    p.method === 'cash'
      ? context.mapping.require('cash')
      : bankLedgerAccount(context, p.bankAccountId);
  if (!money.ok) return money;
  const amount = moneyOf(p.amount);
  const customer =
    p.customerId === null ? {} : { partyType: 'customer' as const, partyId: p.customerId };
  return ok({
    journalDate: dateOf(p.at, context.settings),
    narration: `Receipt against invoice (${p.method})`,
    sourceType: SALES_SOURCE_TYPES.invoicePayment,
    sourceId: p.paymentId,
    branchId: null,
    lines: compactLines([debit(money.value, amount), credit(ar.value, amount, customer)]),
  });
};

/**
 * Mirror of the invoice: Dr Sales, Dr GST Output / Cr AR.
 *
 * TODO(later-stock-return-cogs): returned goods go back to stock in the inventory module, but the
 * catalog has no event carrying their cost yet, so COGS is not reversed for credit-note returns.
 * A voided invoice is handled (its COGS journal is reversed with the invoice journal).
 */
export const creditNoteIssuedRule: PostingRule<'CreditNoteIssued'> = (event, context) => {
  const p = event.payload;
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  const sales = context.mapping.require('sales');
  if (!sales.ok) return sales;
  const taxes = taxLines(p.taxBreakup, context, 'debit');
  if (!taxes.ok) return taxes;
  const customer =
    p.customerId === null ? {} : { partyType: 'customer' as const, partyId: p.customerId };
  const total = moneyOf(p.total);
  const lines = compactLines([
    debit(sales.value, moneyOf(p.subtotal)),
    ...taxes.value,
    credit(ar.value, total, customer),
  ]);
  return ok({
    journalDate: dateOf(p.issuedAt, context.settings),
    narration: `Credit note ${p.creditNoteNumber}`,
    sourceType: SALES_SOURCE_TYPES.creditNote,
    sourceId: p.creditNoteId,
    branchId: null,
    lines,
  });
};
