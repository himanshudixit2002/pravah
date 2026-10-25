import { type EventPayload } from '@pravah/events';
import { ok, type Money, type Result } from '@pravah/kernel';
import { type AccountId } from '../ids';
import { compactLines, credit, debit, type JournalLineInput } from '../journal-line';
import { taxLines } from './sales';
import { bankLedgerAccount, dateOf, moneyOf, type PostingContext, type PostingRule } from './types';

export const PURCHASING_SOURCE_TYPES = {
  bill: 'vendor_bill',
  billPayment: 'vendor_bill_payment',
  expense: 'expense',
} as const;

function debitAccountFor(
  line: {
    readonly kind: 'inventory' | 'expense' | 'asset';
    readonly expenseCategoryKey: string | null;
  },
  context: PostingContext,
): Result<AccountId> {
  switch (line.kind) {
    case 'inventory':
      // The receipt already debited inventory against GRNI; the bill clears the accrual.
      return context.mapping.require('grni');
    case 'asset':
      return context.mapping.require('fixed_assets');
    case 'expense':
      return context.mapping.expenseFor(line.expenseCategoryKey);
  }
}

type BillTaxBreakup = EventPayload<'VendorBillRecorded'>['taxBreakup'];

/**
 * Input credit, one line per tax type and rate so the tax summary can split CGST / SGST / IGST.
 * A bill without a breakup books its tax total on one untyped line. A breakup that does not add up
 * to the tax total leaves the journal unbalanced, which fails the posting instead of guessing.
 */
function inputTaxLines(
  breakup: BillTaxBreakup,
  taxTotal: Money,
  gstInput: AccountId,
): JournalLineInput[] {
  if (breakup.length === 0) return [debit(gstInput, taxTotal)];
  return breakup.map((tax) =>
    debit(gstInput, moneyOf(tax.taxAmount), {
      taxType: tax.taxType,
      taxRateBasisPoints: BigInt(tax.rateBasisPoints),
    }),
  );
}

/**
 * Dr GRNI / Expense / Fixed Assets per line, Dr GST Input per type / Cr AP. Under reverse charge
 * the business owes the tax itself: Dr GST Input, Cr GST Output per type, Cr AP for the taxable value.
 */
export const vendorBillRecordedRule: PostingRule<'VendorBillRecorded'> = (event, context) => {
  const p = event.payload;
  const ap = context.mapping.require('ap');
  if (!ap.ok) return ap;
  const gstInput = context.mapping.require('gst_input');
  if (!gstInput.ok) return gstInput;
  const lines: JournalLineInput[] = [];
  for (const line of p.lines) {
    const account = debitAccountFor(line, context);
    if (!account.ok) return account;
    lines.push(debit(account.value, moneyOf(line.taxableAmount), { narration: line.description }));
  }
  const vendor = { partyType: 'vendor' as const, partyId: p.vendorId };
  lines.push(...inputTaxLines(p.taxBreakup, moneyOf(p.taxTotal), gstInput.value));
  if (p.reverseCharge) {
    const output = taxLines(p.taxBreakup, context, 'credit');
    if (!output.ok) return output;
    lines.push(...output.value, credit(ap.value, moneyOf(p.subtotal), vendor));
  } else {
    lines.push(credit(ap.value, moneyOf(p.total), vendor));
  }
  return ok({
    journalDate: dateOf(p.billDate, context.settings),
    narration: `Vendor bill ${p.billNumber}`,
    sourceType: PURCHASING_SOURCE_TYPES.bill,
    sourceId: p.billId,
    branchId: null,
    lines: compactLines(lines),
  });
};

/** Dr AP / Cr Bank (or Cash when no bank account is named). */
export const vendorBillPaidRule: PostingRule<'VendorBillPaid'> = (event, context) => {
  const p = event.payload;
  const ap = context.mapping.require('ap');
  if (!ap.ok) return ap;
  const money = bankLedgerAccount(
    context,
    p.bankAccountId,
    p.bankAccountId === null ? 'cash' : 'bank',
  );
  if (!money.ok) return money;
  const amount = moneyOf(p.amount);
  return ok({
    journalDate: dateOf(p.paidAt, context.settings),
    narration: 'Payment against vendor bill',
    sourceType: PURCHASING_SOURCE_TYPES.billPayment,
    sourceId: p.paymentId,
    branchId: null,
    lines: compactLines([
      debit(ap.value, amount, { partyType: 'vendor', partyId: p.vendorId }),
      credit(money.value, amount),
    ]),
  });
};

/** Dr Expense (category), Dr GST Input / Cr the paying bank or cash account. */
export const expenseRecordedRule: PostingRule<'ExpenseRecorded'> = (event, context) => {
  const p = event.payload;
  const expense = context.mapping.expenseFor(p.categoryKey);
  if (!expense.ok) return expense;
  const gstInput = context.mapping.require('gst_input');
  if (!gstInput.ok) return gstInput;
  // `paidFromAccountId` may name a bank account or a ledger account; otherwise it was paid in cash.
  const asLedger =
    p.paidFromAccountId !== null &&
    context.mapping.account(p.paidFromAccountId as AccountId) !== null
      ? ok(p.paidFromAccountId as AccountId)
      : bankLedgerAccount(context, p.paidFromAccountId, 'cash');
  if (!asLedger.ok) return asLedger;
  const amount = moneyOf(p.amount);
  const tax = moneyOf(p.taxAmount);
  return ok({
    journalDate: dateOf(p.at, context.settings),
    narration: `Expense: ${p.categoryKey}`,
    sourceType: PURCHASING_SOURCE_TYPES.expense,
    sourceId: p.expenseId,
    branchId: null,
    lines: compactLines([
      debit(expense.value, amount),
      debit(gstInput.value, tax),
      credit(asLedger.value, amount.add(tax)),
    ]),
  });
};
