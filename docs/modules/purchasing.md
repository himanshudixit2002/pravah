# purchasing

Wave 2 · `@pravah/purchasing` · migration `20261021020300_purchasing.sql` · pgTAP `supabase/tests/purchasing.sql` · ADR range 0066-0067 ([ADR-0066](../adr/0066-purchasing-stock-and-ledger-integration.md): stock and ledger integration, [ADR-0067](../adr/0067-purchasing-amounts-and-vendor-bank-details.md): bill amounts and masked bank details)

## Responsibilities

Everything a business buys:

- **Vendors**: profile, GST identity (registered vendors carry a GSTIN with a valid check character; the state follows the GSTIN), payment terms, contact and address, bank details stored masked (last four digits).
- **Purchase orders** priced from the catalog (cost price and GST rate unless given) with estimated GST, sent, received in parts, short-closed or cancelled.
- **Goods receipts** (GRN) against a sent order or standalone, with optional batches (`inventory.advanced`): the stock goes in through inventory's `inventory_receive` in the same transaction.
- **Vendor bills** from goods receipts, an order or standalone (expense and asset lines), with GST input computed by the tax module's `TaxCalculator` (CGST + SGST or IGST, cess, exempt/nil-rated supplies, reverse charge), drafts, numbering, voiding.
- **Payments** against named bills or spread over the oldest due bills; **debit notes** (price difference, discount, shortage, damage) and **returns to vendor** (debit note plus stock out through `inventory_adjust`).
- **Expenses** with a category (seeded per organization: rent, salaries, utilities, marketing, transport, software, bank_charges, misc, plus custom ones), optional GST input, the paying account and a receipt photo (file id); **recurring expenses** recorded by a daily job.
- **Payables data**: aging, outstanding, due soon; payables reminders through `VendorBillDue`. The vendor ledger, aging report and statements live in accounting, which consumes the events.

Not responsible for: stock levels and valuation (inventory), journals (accounting posts from the events), the GST ledger and returns (tax), files (files module), notifications (notifications consumes `VendorBillDue`).

## Entities and invariants

| Entity | Invariants | Where enforced |
| --- | --- | --- |
| `Vendor` (`domain/vendor.ts`) | name 2-200; registered ⇔ GSTIN (pattern, state code, mod-36 check character); state = GSTIN prefix; overseas vendors have no state; terms 0-365 days; email/phone/pincode formats; live GSTIN unique per organization; archived vendors take no new documents but can still be paid | `createVendor`/`updateVendor`, `vendors_registered_gstin`, `vendors_gstin_state`, `vendors_organization_id_gstin_idx`, `app.purchasing_active_vendor` |
| `VendorBankDetails` (`domain/bank-details.ts`) | account number stored as `XXXX…1234` only; IFSC and UPI formats | `buildBankDetails`, `vendors.bank_account_masked` check (a full number is refused by the database) |
| `PurchaseOrder` (`domain/purchase-order.ts`) | 1-200 lines of stockable catalog variants (services refused); quantity > 0; one currency; edits only in draft; received ≤ ordered per line; status from the state machine | `draftPurchaseOrder`, `receiveAgainstOrder`, `purchase_order_lines_received_within`, `purchasing_save_purchase_order` |
| `GoodsReceipt` (`domain/goods-receipt.ts`) | lines against the order's lines of the same variant (or standalone); value = unit cost × quantity half-up; batches with expiry ≥ manufacture; billed ≤ received; returned ≤ received | `buildGoodsReceipt`, `matchReceiptToOrder`, `goods_receipt_lines_billed_within`/`returned_within`, `purchasing_receive_goods` |
| `VendorBill` (`domain/vendor-bill.ts`) | stock lines reference a goods receipt line of the same vendor, never billing more than is unbilled; expense lines need a live category; subtotal = Σ taxable, total = subtotal + tax (no round-off), payable = total or, under reverse charge, subtotal; breakup tax = tax total; number once recorded; a vendor invoice number recorded once per vendor; paid + debited ≤ payable; void only without payments or debit notes | `checkTaxConsistency`, `draftVendorBill`, `applyPayment`, `applyDebit`, `voidBill`, `vendor_bills_totals`, `vendor_bills_settled_within`, `vendor_bills_vendor_invoice_idx`, `purchasing_record_bill` |
| `DebitNote` (`domain/debit-note.ts`) | lines of the bill, once each, by quantity (at the bill's unit cost) or by value; per line: debited quantity ≤ quantity and debited taxable ≤ taxable; total applied ≤ outstanding; returns only on stock lines, by quantity, from the receipt's location | `planDebitNote`, `buildDebitNote`, `vendor_bill_lines_debited_within`, `purchasing_issue_debit_note` |
| `VendorPayment` (`domain/payment.ts`) | one row per bill (shared `group_id`); amount > 0 and ≤ outstanding; bills of the paid vendor; oldest-due allocation never exceeds a bill and allocates exactly the amount (property-tested) | `allocateOldestFirst`, `settleBills`, `purchasing_record_payment` |
| `Expense` (`domain/expense.ts`) | category key slug; total > 0; total = amount + tax; recurring id ⇔ occurrence date; no reverse charge (`ExpenseRecorded` has no such flag) | `buildExpense`, `expenses_totals`, `expenses_occurrence`, `expenses_recurring_occurrence_idx` |
| `ExpenseCategory` | key `^[a-z][a-z0-9_]{1,39}$`, unique per organization, never changes (accounting maps `expense_<key>`); members never create system categories | `createExpenseCategory`, `expense_categories_guard` |
| `RecurringExpense` (`domain/recurring-expense.ts`) | occurrence k = start + k steps (months clamp to the month end, never drift; property-tested); end ≥ start; each occurrence recorded once; run state and priced amounts change only in the job | `occurrenceOn`, `advanceSchedule`, `recurring_expenses_guard`, `purchasing_run_recurring_expense` |

Money is `Money` (bigint paise) in TypeScript and `*_minor bigint` + `currency char(3)` in SQL, capped at 2^53 − 1 so rows stay exact as JSON numbers. Quantities are `Quantity` (×1000) / `*_scaled bigint`.

## State machines

```mermaid
stateDiagram-v2
  [*] --> draft: CreatePurchaseOrder (PO number)
  draft --> draft: UpdatePurchaseOrder
  draft --> sent: SendPurchaseOrder
  draft --> cancelled: CancelPurchaseOrder
  sent --> cancelled: CancelPurchaseOrder (nothing received)
  sent --> partially_received: ReceiveGoods (part)
  sent --> received: ReceiveGoods (all)
  partially_received --> partially_received: ReceiveGoods (part)
  partially_received --> received: ReceiveGoods (rest)
  partially_received --> closed: ClosePurchaseOrder (short close)
  received --> closed: ClosePurchaseOrder
```

```mermaid
stateDiagram-v2
  [*] --> draft: RecordVendorBill(saveAsDraft)
  [*] --> recorded: RecordVendorBill (BILL number, VendorBillRecorded)
  draft --> recorded: RecordVendorBill(billId)
  draft --> void: VoidVendorBill
  recorded --> void: VoidVendorBill (no payments, no debit notes; VendorBillVoided)
  recorded --> partially_paid: payment leaves something outstanding
  recorded --> paid: payment or debit note settles to zero
  partially_paid --> partially_paid: payment
  partially_paid --> paid: payment or debit note settles to zero
```

A debit note that leaves something outstanding does not change the status (it is not a payment). Overdue is derived (`dueAt < now` and open), never stored.

## Main flow

```mermaid
sequenceDiagram
  participant UI as Dashboard
  participant RG as ReceiveGoodsUseCase
  participant DB as Postgres
  participant INV as inventory_receive
  participant RB as RecordVendorBillUseCase
  participant TX as TaxCalculator (tax)
  participant W as event-worker
  UI->>RG: receive(order line, qty)
  RG->>DB: rpc purchasing_receive_goods
  DB->>DB: lock order, check open qty, GRN number, lines
  DB->>INV: inventory_receive(org, location, 'goods_receipt', receipt id, lines)
  DB->>DB: append GoodsReceived (same transaction)
  UI->>RB: record bill (receipt line, vendor invoice no.)
  RB->>TX: calculate(lines, supplier state, place of supply, reverse charge)
  RB->>DB: rpc purchasing_record_bill (lines, taxes, totals)
  DB->>DB: totals add up, unbilled cap, duplicate invoice, BILL number, append VendorBillRecorded
  W->>W: accounting: Dr Inventory / Cr GRNI, then Dr GRNI + GST Input / Cr AP; tax: GST ledger row
```

## Ports (`src/domain/ports.ts`)

| Port | Adapters |
| --- | --- |
| `VendorRepository` | `InMemoryVendorRepository`, `SupabaseVendorRepository` (PostgREST under RLS; keyset on `(name_key, id)`) |
| `PurchaseOrderRepository`, `GoodsReceiptRepository`, `VendorBillRepository`, `VendorPaymentRepository`, `DebitNoteRepository`, `ExpenseRepository` | in-memory units of work mirroring the SQL rules; Supabase adapters calling the SQL functions and reading `row + lines` documents |
| `ExpenseCategoryRepository`, `RecurringExpenseRepository`, `PayablesReminderRepository` | in-memory; Supabase (`purchasing_ensure_categories`, RLS writes, `purchasing_due_recurring_expenses`, `purchasing_run_recurring_expense`, `purchasing_remind_payables_due`) |
| `ProductCatalog` | `InMemoryProductCatalog`, `CatalogProductCatalog` (over `@pravah/catalog`'s repository), `SupabaseProductCatalog` (`purchasing_product_snapshots`: buyers may lack `product.view`) |
| `BusinessProfileSource` | `InMemoryBusinessProfiles`, `SupabaseBusinessProfiles` (organization `state_code`, default branch) |
| `InventoryGateway` | `RecordingInventoryGateway` (in memory); `stockMovedBySql` (Supabase: the SQL functions call inventory themselves) |
| `TaxCalculator` (from `@pravah/tax`) | `IndianGstCalculator` by default |
| `ReceiptCapture` | file ids only (`receiptFileId`, `attachmentFileId`), checked against `files` in SQL |

Every event-producing write is a repository unit of work (ADR-0051): the SQL function appends to the outbox in its transaction and the in-memory adapter publishes to the bus it was built with, so the deps have no publisher. Contract suites (`src/infrastructure/__contracts__`, published as `@pravah/purchasing/testing`, ADR-0085) cover `VendorRepository` and `ExpenseCategoryRepository`; the Supabase adapters are tested with a scripted client plus a real `createClient(...)` compatibility test.

## Use cases (`src/application`)

| Use case | Permission | Notes |
| --- | --- | --- |
| `CreateVendor`, `UpdateVendor`, `ArchiveVendor` | `purchase.manage` | optimistic concurrency on `version` |
| `CreatePurchaseOrder`, `UpdatePurchaseOrder` | `purchase.manage`, `inventory.basic` | idempotency key on create; branch access on the location |
| `SendPurchaseOrder`, `CancelPurchaseOrder`, `ClosePurchaseOrder` | `purchase.manage` | one state step each |
| `ReceiveGoods` | `purchase.manage`; batches need `inventory.advanced` | location: given, the order's, else the default branch; branch access; idempotent |
| `RecordVendorBill`, `VoidVendorBill` | `purchase.manage` | GST via `TaxCalculator`; due date from the vendor's terms; drafts; idempotent record |
| `RecordVendorPayment` | `purchase.manage` | named allocations or oldest-due spread; idempotent |
| `IssueDebitNote` | `purchase.manage` | GST priced with the bill's own tax context; idempotent |
| `ReturnToVendor` | `purchase.manage` + `inventory.adjust` | debit note with returned quantities, stock out per receipt location |
| `RecordExpense`, `CreateRecurringExpense` | `expense.manage`, `accounting.basic` | GST optional (only when the supplier charges it); inclusive or exclusive amounts |
| `CreateExpenseCategory`, `SetRecurringExpenseActive` | `expense.manage` | |
| `RunRecurringExpenses` (job) | service role | each due occurrence once, catch-up capped at 24 |
| `RemindPayablesDue` (job) | service role | due soon (default 3 days) and overdue, once per stage |
| `ListVendors`, `GetVendor` | `purchase.manage`, `ledger.view` or `expense.manage` | |
| `ListPurchaseOrders`, `GetPurchaseOrder`, `ListGoodsReceipts`, `GetGoodsReceipt`, `ListBills`, `GetBill`, `ListVendorPayments`, `ListDebitNotes`, `GetPayablesSummary` | `purchase.manage` or `ledger.view` | keyset `(date, id)`; bills filter by status, vendor, overdue / due within N days |
| `ListExpenses`, `GetExpenseSummary`, `ListRecurringExpenses`, `ListExpenseCategories` | `expense.manage` or `ledger.view` (categories also `purchase.manage`) | |

## Tables and RLS

| Table | Notes |
| --- | --- |
| `vendors` | `name_key` (generated `lower(name)`) sort key; `unique (organization_id, id)` for same-organization FKs; masked bank columns |
| `purchase_orders` + `purchase_order_lines` | `PO` numbers; lines FK `(organization_id, product_id)` → `products`; `received_scaled` |
| `goods_receipts` + `goods_receipt_lines` | `GRN` numbers; location → `branches`; `billed_scaled`, `returned_scaled` |
| `vendor_bills` + `vendor_bill_lines` | `BILL` numbers (null in draft); `payable_minor`, `paid_minor`, `debited_minor`; breakup jsonb in the events' shape |
| `vendor_bill_reminders` | one row per bill and stage (kept off `vendor_bills` so reminders never bump its version) |
| `debit_notes` + `debit_note_lines` | `DN` numbers; `applied_minor`; line `unit`, `returned_scaled`, `location_id` |
| `vendor_payments` | one row per bill, `group_id` |
| `expense_categories` | seeded defaults, `unique (organization_id, key)` |
| `recurring_expenses` | `start_on`, `occurrences_run`, `next_run_on`, guard trigger |
| `expenses` | `EXP` numbers; `unique (recurring_expense_id, occurrence_on)` |

RLS select: purchase documents for `purchase.manage` or `ledger.view` (or platform admin, `app.purchasing_can_view`); vendors also for `expense.manage`; expenses and templates for `expense.manage` or `ledger.view`; categories also for `purchase.manage`. Direct writes only for vendors (`purchase.manage`), custom categories and recurring templates (`expense.manage`), both under guard triggers; every other table is written by the functions only (insert/update/delete revoked from `authenticated`). `anon` holds no privilege on any table. Composite foreign keys keep vendors, orders, bills, categories, templates and products inside their organization.

## SQL functions

| Function | Who | Notes |
| --- | --- | --- |
| `purchasing_ensure_categories(org)` | authenticated, service | seeds defaults, returns all |
| `purchasing_product_snapshots(org, variant_ids)` | authenticated, service | catalog facts for buyers without `product.view` |
| `purchasing_save_purchase_order(org, order, expected_version, idempotency_key, correlation_id)` | authenticated, service | create (PO number), revise a draft, or one status step |
| `purchasing_receive_goods(org, receipt, idempotency_key, correlation_id)` | authenticated, service | calls `inventory_receive(org, location, 'goods_receipt', id, lines, received_at)`; `GoodsReceived` |
| `purchasing_record_bill(org, bill, as_draft, expected_version, idempotency_key, correlation_id)` | authenticated, service | draft or record; `VendorBillRecorded` |
| `purchasing_void_bill(org, bill_id, reason, expected_version, correlation_id)` | authenticated, service | `VendorBillVoided` for recorded bills |
| `purchasing_record_payment(org, payment, idempotency_key, correlation_id)` | authenticated, service | bills locked in id order; `VendorBillPaid` per row |
| `purchasing_issue_debit_note(org, note, idempotency_key, correlation_id)` | authenticated, service | returns call `inventory_adjust` per location (one line per tracked variant, idempotency key `debit_note:<id>:<location>`); `DebitNoteIssued` |
| `purchasing_record_expense(org, expense, idempotency_key, correlation_id)` | authenticated, service | `ExpenseRecorded` |
| `purchasing_payables_summary(org, as_of, due_soon_days, top)`, `purchasing_expense_totals(org, from, to)` | authenticated, service | aggregates with the RLS permission rule |
| `purchasing_due_recurring_expenses(as_of, limit)`, `purchasing_run_recurring_expense(recurring_id, occurrence_on, expense_id, correlation_id)`, `purchasing_remind_payables_due(as_of, due_soon_days, limit, correlation_id)` | service role only | jobs; refuse API callers in the body too |

All are `security definer`, `set search_path = public`, refuse anonymous callers, treat a call without a JWT as the service, check the member's permission with `app.has_permission`, raise `CODE: message`, and have their grants set by name (Supabase's default privileges grant new functions to `anon` and `authenticated`). Retries with an idempotency key serialise on a transaction advisory lock and return the stored result. Errors map back through `mapSupabaseError` (codes plus `vendors_organization_id_gstin_idx`, `vendor_bills_vendor_invoice_idx`, the within-checks).

## Events

Published (catalog `packages/events/src/catalog/purchasing.ts`):

| Event | When | Consumers |
| --- | --- | --- |
| `GoodsReceived` v1 | receipt recorded | accounting (Dr Inventory / Cr GRNI), inventory (replay of the in-transaction receipt), reporting |
| `VendorBillRecorded` v1 | bill recorded | accounting (Dr GRNI/Expense/Assets + GST Input / Cr AP; reverse charge: Cr GST Output, Cr AP taxable), tax (GST ledger), reporting |
| `VendorBillPaid` v1 | each payment row | accounting (Dr AP / Cr bank or cash), reporting |
| `ExpenseRecorded` v1 | expense recorded (also by the job) | accounting (Dr expense category + GST Input / Cr paying account), reporting |
| `VendorBillVoided` v1 (new) | recorded bill voided | accounting and tax should reverse (follow-up) |
| `DebitNoteIssued` v1 (new) | debit note issued | accounting should post Dr AP / Cr GRNI, expense or assets / Cr GST Input (follow-up) |
| `VendorBillDue` v1 (new) | reminders job | notifications should send a payables reminder (follow-up) |

Consumed: none (purchasing keeps no rows keyed by customer, so `CustomerMerged` does not apply).

## Extension points

- Another tax regime: pass another `TaxCalculator` to the composition (the tax module's registry).
- Receive-and-bill in one action: a use case composing `ReceiveGoods` and `RecordVendorBill` (two units of work; the GRNI balance between them is a valid state).
- Vendor advances and vendor credits: today an overpayment and a debit note above the outstanding amount are refused.
- Returns of a specific batch: `inventory_adjust` accepts a `batchId`; the debit note line would carry it.

## Open items

- Follow-ups for other modules (ADR-0066): accounting posting rules for `DebitNoteIssued` and the reversal on `VendorBillVoided`; tax reversal of the vendor bill ledger row on `VendorBillVoided`; a notifications template for `VendorBillDue`; `docs/events.md` regeneration.
- In memory, document numbers and recurring dates use one time zone (Asia/Kolkata by default); SQL uses each organization's.
