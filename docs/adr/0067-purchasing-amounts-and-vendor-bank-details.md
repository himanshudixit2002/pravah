# ADR-0067: Purchase document amounts and vendor bank details

Status: Accepted · Date: 2026-10-26

## Context

Accounting credits payables with exactly the `total` of `VendorBillRecorded` (or its `subtotal` under
reverse charge) and debits the lines and the tax breakup; there is no round-off line for bills, so
any difference unbalances the journal. Under reverse charge the business, not the vendor, pays the
GST. The specification asks for vendor bank details "masked", and accounting's own bank accounts
already store only a masked account number.

## Decision

- Purchase documents carry no rupee round-off: total = subtotal + tax exactly, the tax is computed
  per line by the tax module's calculator (line rounding, `roundTotal: false`) and the breakup must
  add up to the tax total. `checkTaxConsistency` (TypeScript) and the SQL functions refuse anything
  else (`PURCHASING_TOTALS_MISMATCH`).
- Every bill stores `payable_minor` = total, or subtotal under reverse charge. Payments and debit
  notes settle against it (paid + debited ≤ payable, a check constraint); a debit note takes off its
  own payable share computed the same way. Only registered vendors charge GST; composition,
  unregistered and overseas vendors produce bills without tax unless reverse charge applies.
  Expenses never use reverse charge (`ExpenseRecorded` has no such flag); such purchases go through
  bills.
- Vendor bank details keep the holder, bank name, IFSC and UPI ID and only a masked account number
  (`XXXXXXXX1234`, a check constraint refuses anything else). The full number is accepted on input
  and masked in the domain; it is never stored or returned.

## Alternatives

- Round bills to the rupee like sales invoices: accounting would need a rounding line for bills and
  vendors' own round-off would rarely match ours; the vendor's invoice total is what is owed.
- Store the full account number behind a column grant and reveal it through a function: a larger
  attack surface for little value, since payments happen in the bank's application.

## Consequences

- A vendor invoice with its own round-off is entered with the round-off as an expense line (or the
  line amounts adjusted) so the totals still match what is owed.
- Payment instructions need the vendor's full account number from the vendor's invoice or the bank.
