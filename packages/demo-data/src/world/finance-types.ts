/**
 * Money flows of one business: sales history with GST, payments and credit notes, purchases and
 * expenses, and the books (bank accounts, opening balances, journals, a bank statement). Amounts are
 * bigint paise; dates are IST calendar dates (`YYYY-MM-DD`) or instants.
 */

export type SalePaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer';

/** One payment against an invoice: the whole balance or a share of the invoice total. */
export interface DemoInvoicePayment {
  readonly method: SalePaymentMethod;
  /** `full` settles what is left; a number is basis points of the invoice total. */
  readonly share: 'full' | number;
  readonly receivedAt: Date;
  readonly reference: string | null;
}

export interface DemoInvoiceLine {
  readonly productKey: string;
  readonly variantKey: string;
  readonly quantity: string;
  readonly discountBasisPoints: number | null;
}

/** What the invoice should look like once the seed is done (tests check the plan against it). */
export type DemoInvoiceOutcome = 'paid' | 'partially_paid' | 'unpaid' | 'overdue' | 'void';

export interface DemoCreditNote {
  readonly key: string;
  readonly daysAfterIssue: number;
  readonly reason: string;
  readonly returns: readonly { readonly lineIndex: number; readonly quantity: string }[];
}

/** Totals the generator expects from the catalog prices (the sales module computes the real ones). */
export interface DemoInvoiceEstimate {
  readonly taxableMinor: bigint;
  readonly cgstMinor: bigint;
  readonly sgstMinor: bigint;
  readonly igstMinor: bigint;
  readonly totalMinor: bigint;
}

export interface DemoInvoice {
  readonly key: string;
  readonly branchCode: string;
  /** `null` is a walk-in sale without a customer record. */
  readonly customerKey: string | null;
  readonly issuedAt: Date;
  readonly placeOfSupplyStateCode: string;
  readonly interState: boolean;
  readonly lines: readonly DemoInvoiceLine[];
  readonly paymentTermsDays: number;
  readonly payments: readonly DemoInvoicePayment[];
  readonly outcome: DemoInvoiceOutcome;
  readonly creditNote: DemoCreditNote | null;
  readonly voidReason: string | null;
  readonly estimate: DemoInvoiceEstimate;
}

// ---------------------------------------------------------------------------
// Purchasing
// ---------------------------------------------------------------------------

export interface DemoVendor {
  readonly key: string;
  readonly name: string;
  readonly legalName: string;
  readonly gstin: string | null;
  readonly pan: string | null;
  readonly stateCode: string;
  readonly phone: string;
  readonly email: string | null;
  readonly contactPerson: string;
  readonly paymentTermsDays: number;
  readonly address: {
    readonly line1: string;
    readonly city: string;
    readonly stateCode: string;
    readonly postalCode: string;
  };
}

/** Stock bought from a vendor: received into a branch, billed, and (maybe) paid. */
export interface DemoPurchase {
  readonly key: string;
  readonly vendorKey: string;
  readonly branchCode: string;
  readonly receivedAt: Date;
  readonly vendorInvoiceNumber: string;
  readonly lines: readonly {
    readonly productKey: string;
    readonly variantKey: string;
    readonly quantity: string;
    readonly unitCostMinor: bigint;
  }[];
  /** `null`: the bill stays unpaid (it shows in payables). */
  readonly payment: {
    readonly paidAt: Date;
    readonly method: 'bank_transfer' | 'upi' | 'cash' | 'cheque';
    readonly share: 'full' | number;
  } | null;
}

/** Purchasing's default expense categories (`DEFAULT_EXPENSE_CATEGORIES`). */
export type DemoExpenseCategory =
  | 'rent'
  | 'salaries'
  | 'utilities'
  | 'marketing'
  | 'transport'
  | 'software'
  | 'bank_charges'
  | 'misc';

export interface DemoExpense {
  readonly key: string;
  readonly at: Date;
  readonly categoryKey: DemoExpenseCategory;
  readonly description: string;
  readonly payeeName: string;
  readonly amountMinor: bigint;
  readonly amountIncludesTax: boolean;
  readonly taxRateBasisPoints: number;
  readonly method: 'cash' | 'upi' | 'bank_transfer' | 'card';
  readonly paidFrom: 'cash' | 'bank';
  readonly branchCode: string | null;
}

// ---------------------------------------------------------------------------
// Accounting
// ---------------------------------------------------------------------------

export interface DemoBankAccount {
  readonly key: string;
  readonly name: string;
  readonly bankName: string;
  readonly accountNumber: string;
  readonly ifsc: string;
  readonly upiId: string | null;
  readonly openingBalanceMinor: bigint;
  readonly openingDate: string;
}

/** A ledger line by account code (the chart template's codes, e.g. 5110 Rent). */
export interface DemoJournalLine {
  readonly accountCode: string;
  readonly debitMinor: bigint;
  readonly creditMinor: bigint;
  readonly narration: string | null;
}

export interface DemoJournal {
  readonly key: string;
  readonly date: string;
  readonly narration: string;
  readonly lines: readonly DemoJournalLine[];
}

export interface DemoStatementLine {
  readonly date: string;
  readonly narration: string;
  readonly debitMinor: bigint;
  readonly creditMinor: bigint;
  /** How the bookkeeper categorizes it when no rule matches (an account code). */
  readonly categoryAccountCode: string;
}

export interface DemoReconciliationRule {
  readonly pattern: string;
  readonly direction: 'debit' | 'credit';
  readonly accountCode: string;
}

export interface DemoBankStatement {
  readonly bankAccountKey: string;
  readonly lines: readonly DemoStatementLine[];
  /** The export file as the bank would produce it (`Date,Narration,Withdrawal,Deposit,Balance`). */
  readonly csv: string;
  readonly statementDate: string;
  readonly closingBalanceMinor: bigint;
}

export interface DemoFixedAsset {
  readonly key: string;
  readonly name: string;
  readonly costMinor: bigint;
  readonly salvageMinor: bigint;
  readonly purchaseDate: string;
  readonly method: 'straight_line';
  readonly lifeYears: number;
}

export interface DemoBudget {
  readonly accountCode: string;
  readonly monthlyMinor: bigint;
  readonly months: readonly string[];
}

export interface DemoAccountingPlan {
  readonly bankAccounts: readonly DemoBankAccount[];
  /** Balanced opening entries (cash in hand, capital...) as of the history start. */
  readonly openingBalances: {
    readonly asOf: string;
    readonly entries: readonly DemoJournalLine[];
  };
  readonly journals: readonly DemoJournal[];
  readonly recurringRent: {
    readonly name: string;
    readonly amountMinor: bigint;
    readonly startDate: string;
  } | null;
  readonly statement: DemoBankStatement;
  readonly rules: readonly DemoReconciliationRule[];
  readonly fixedAssets: readonly DemoFixedAsset[];
  readonly budgets: readonly DemoBudget[];
}

export interface FinancePlan {
  readonly invoices: readonly DemoInvoice[];
  readonly vendors: readonly DemoVendor[];
  readonly purchases: readonly DemoPurchase[];
  readonly expenses: readonly DemoExpense[];
  readonly accounting: DemoAccountingPlan;
}
