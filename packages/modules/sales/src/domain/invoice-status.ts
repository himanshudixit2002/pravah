import { CommonErrors, err, ok, type DomainError, type Money, type Result } from '@pravah/kernel';

/**
 * Invoice states (SPEC: draft → issued → partially paid → paid or overdue → void). `paid` means
 * settled: payments, credit notes and write-offs together cover the grand total.
 */
export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'void',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Statuses an issued invoice can be in before it is voided: money can move. */
export const OPEN_STATUSES: readonly InvoiceStatus[] = ['issued', 'partially_paid', 'overdue', 'paid'];
/** Statuses with something left to collect (the overdue job and reminders look at these). */
export const COLLECTIBLE_STATUSES: readonly InvoiceStatus[] = ['issued', 'partially_paid', 'overdue'];

/**
 * Allowed moves. A refund can move a paid invoice back (to partially paid, issued or overdue); an
 * overdue invoice stays overdue until settled because its due date never moves back. Only an
 * invoice with nothing received can be voided. The SQL functions hold the same table.
 */
export const INVOICE_TRANSITIONS: Readonly<Record<InvoiceStatus, readonly InvoiceStatus[]>> = {
  draft: ['issued', 'void'],
  issued: ['partially_paid', 'paid', 'overdue', 'void'],
  partially_paid: ['paid', 'overdue', 'issued'],
  overdue: ['paid', 'void'],
  paid: ['partially_paid', 'issued', 'overdue'],
  void: [],
};

/** Staying put is allowed for live invoices (a partial payment on an overdue one), never for void. */
export function canMoveInvoice(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return (from === to && from !== 'void') || INVOICE_TRANSITIONS[from].includes(to);
}

export function moveInvoice(from: InvoiceStatus, to: InvoiceStatus): Result<InvoiceStatus, DomainError> {
  return canMoveInvoice(from, to)
    ? ok(to)
    : err(CommonErrors.InvalidStateTransition({ from, to, aggregate: 'invoice' }));
}

export interface SettlementFacts {
  readonly grandTotal: Money;
  readonly paid: Money;
  readonly credited: Money;
  readonly writtenOff: Money;
  readonly dueAt: Date | null;
  readonly now: Date;
}

/** Grand total less everything received, credited or written off; never negative. */
export function outstandingOf(f: Pick<SettlementFacts, 'grandTotal' | 'paid' | 'credited' | 'writtenOff'>): Money {
  const due = f.grandTotal.subtract(f.paid).subtract(f.credited).subtract(f.writtenOff);
  return due.isNegative() ? due.subtract(due) : due;
}

/** What an open invoice's status should be after money moved (pure; the SQL mirrors it). */
export function settledStatus(f: SettlementFacts): InvoiceStatus {
  if (outstandingOf(f).isZero()) return 'paid';
  if (f.dueAt !== null && f.dueAt.getTime() < f.now.getTime()) return 'overdue';
  const received = f.paid.add(f.credited).add(f.writtenOff);
  return received.isPositive() ? 'partially_paid' : 'issued';
}
