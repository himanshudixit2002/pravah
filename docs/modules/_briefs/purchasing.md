# purchasing brief

Wave 2 · `@pravah/purchasing` · migration `20261021020300_purchasing.sql` · pgTAP `supabase/tests/purchasing.sql` · LLD `docs/modules/purchasing.md` · ADR range 0066-0067

## Scope (SPEC: Purchasing and expenses)

Vendors (profile, GSTIN, payment terms, bank details masked), purchase orders → goods receipts → vendor bills → payments, debit notes and returns to vendor, expenses with categories, receipt photo upload (file ids), recurring expenses, vendor ledger/aging data feeds accounting through events, payables due reminders.

## Depends on

Foundation, catalog (snapshots), inventory (`GoodsReceived` event triggers receipt; also call `inventory_receive` inside your receipt function for atomicity — inventory migration precedes yours), tax (GST input on bills: `TaxCalculator`). Consumed by: accounting (events), reporting.

## Public API (minimum)

- Domain: `Vendor`, `PurchaseOrder` (draft → sent → partially_received → received → closed | cancelled), `GoodsReceipt` (lines with received qty, unit cost, batch/expiry), `VendorBill` (draft → recorded → partially_paid → paid | void; lines kind inventory|expense|asset; tax via calculator with reverse charge support), `DebitNote`, `VendorPayment`, `Expense` (category key from a seeded list: rent, salaries, utilities, marketing, transport, software, bank_charges, misc; with GST input optional, paid from account, receipt file), `RecurringExpense`, `ExpenseCategory`.
- Ports: repositories per aggregate; `ReceiptCapture` is just file ids.
- Use cases: `CreateVendor`/`UpdateVendor`, `CreatePurchaseOrder`/`SendPurchaseOrder`/`CancelPurchaseOrder`, `ReceiveGoods` (partial, emits `GoodsReceived`), `RecordVendorBill` (from PO/receipt or standalone; emits `VendorBillRecorded`), `RecordVendorPayment` (emits `VendorBillPaid`), `IssueDebitNote`/`ReturnToVendor`, `RecordExpense` (emits `ExpenseRecorded`), `CreateRecurringExpense`/`RunRecurringExpenses` (job), `ListVendors`, `ListBills` (status, due), `GetPayablesSummary`, `ListExpenses` (by category/period).
- Contracts: DTOs for all.

## Tables

`vendors`, `purchase_orders` + `purchase_order_lines`, `goods_receipts` + `goods_receipt_lines`, `vendor_bills` + `vendor_bill_lines`, `debit_notes` + lines, `vendor_payments`, `expenses`, `expense_categories` (org-scoped with seeded defaults inserted per org on first use via function `purchasing_ensure_categories(p_org)`), `recurring_expenses`. Numbering series PO/GRN/BILL/DN/EXP via foundation function. Money columns minor + currency; audit columns; RLS `purchase.manage` / `expense.manage` (view for `ledger.view` too).

## SQL functions

`purchasing_receive_goods(...)` (calls `inventory_receive`), `purchasing_record_bill(...)`, `purchasing_record_payment(...)`, `purchasing_record_expense(...)`, `purchasing_issue_debit_note(...)`.

## Tests

PO partial receipts state, bill totals with GST input and reverse charge, payment allocation, debit note caps, recurring schedule, handlers none (you emit). pgTAP: isolation for every table, receipt updates stock (inventory tables), bill numbering, payment overpay refused.
