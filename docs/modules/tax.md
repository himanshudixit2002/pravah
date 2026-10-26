# tax

Wave 1 · `@pravah/tax` · migration `20261021010900_tax.sql` · pgTAP `supabase/tests/tax.sql` · ADR range 0085-0089 ([ADR-0085](../adr/0085-tax-contract-suites-test-entry-point.md): contract suites ship as `@pravah/tax/testing`)

## Responsibilities

The tax engine and the GST read models. It owns:

- the `TaxCalculator` port and `IndianGstCalculator`: CGST + SGST intra-state, IGST inter-state (including exports to place of supply `96`), compensation cess ad valorem and per unit, composition scheme (bill of supply, no tax), exempt / nil-rated / non-GST supplies, reverse charge (computed, payable by the recipient), tax-inclusive and exclusive prices, line-level or invoice-level rounding, rounding of the total to the rupee with a round-off line, TDS/TCS hooks (`WithholdingCalculator`, no-op today), amount in words in English and Hindi;
- `TaxRegimeRegistry`: a country is a registration, never a switch statement (`NoTaxCalculator` is the placeholder regime);
- the HSN/SAC master (~180 seeded codes across food, textiles, electronics, vehicles, services) with `suggestHsn`, and the effective-dated GST rate schedule as data that platform admins change without a deploy;
- the `gst_ledger`: one row per sales or purchase rupee document, maintained by event handlers that tolerate redelivery and reordering, and read by the return builders;
- GSTR-1, GSTR-3B (with the statutory input tax credit set-off) and the HSN summary as pure functions over ledger rows (and so over event payload arrays), plus the GSTR-1 JSON for the GSTN offline tool.

It does **not** issue invoices, store GSTINs of customers or vendors (customers and purchasing do; a lookup port reads them), post journals (accounting consumes the breakup), or file returns.

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `TaxInput` / `TaxResult` | supplier state, place of supply, composition, reverse charge, rounding policy, lines (amount or inclusive price, quantity, rate bp, cess bp, cess per unit, supply type) → lines with components, breakup by (head, rate), totals, round-off, words | Exact bigint arithmetic; every rounding is half-up to the paisa. Σ line tax = Σ breakup tax = `taxTotal`; `grandTotal = subtotal + roundOff`, `|roundOff| ≤ 50 paise`; no component is negative for non-negative input; an inclusive line totals exactly its price under line rounding. State codes must be known; line ids unique; one currency; rates 0..100%. |
| `TaxComponent` | head (CGST/SGST/IGST/CESS/VAT/NONE), `rateBasisPoints` (whole), `ratePercent` (exact), amount | The halves of the 0.25% slab are 0.125%: `ratePercent` is exact, `rateBasisPoints` floors to 12. Groups key on `ratePercent`. One CESS component per line carries ad valorem plus specific cess. |
| `HsnEntry` | code (2–8 digits, pk), description, default rate and cess, `isService` (99xx), chapter | Codes are normalised (spaces removed). Suggestions rank exact code, code prefix, every query word present, partial words. |
| `RateScheduleEntry` | id, hsnSac (prefix or full code), rate bp, cess bp, `effectiveFrom`, `effectiveTo` (inclusive, null = current) | Ranges of one code never overlap (domain check and a `btree_gist` exclusion constraint). Lookup: the longest code that prefixes the product code, effective on the date; ties prefer the later start. `closePrevious` ends the open entry the day before the new one. |
| `GstLedgerEntry` | id (first event id), organization, period `YYYY-MM`, document type/id/number, counterparty id + GSTIN, place of supply, supply category, reverse charge, inter-state flag, heads, total, `rateBuckets` (per combined rate), `hsnLines`, `reversedBy` | Unique per (document type, document id); a document id already recorded for another organization is a `CONFLICT`, never overwritten. Replays keep the first id and never clear a reversal. Rupee documents only (`LEDGER_CURRENCY`; handlers refuse others with `TAX_CURRENCY_MISMATCH`, the table checks `currency = 'INR'`). A void that arrives before its document parks a reversed placeholder (`reversalPlaceholder`: zero amounts, `exempt`, the void's period); the document's later upsert fills it in and keeps the reversal. Period is the document date in the business time zone (IST by default). Category: `export` (POS 96) → `b2b` (GSTIN) → `b2cl` (inter-state, unregistered, value > ₹1,00,000) → `b2cs`; zero-tax documents are `nil` (0% GST heads) or `exempt` (NONE heads). Exports keep 0% heads in the taxable kind (zero-rated, not nil-rated). |
| `Gstr1Summary`, `Gstr3bSummary`, `HsnSummary` | see builders | Built only from non-reversed rows of the period. Credit notes subtract, debit notes add. A note follows the section of the supply it amends: B2B → CDNR, B2CL and exports → CDNUR, small B2C → netted into B2CS per place of supply and rate (a row may go negative), nil-rated or exempt → the nil table only. GSTR-3B set-off follows the statutory order (`settleGstLiability`, below); supplier-side reverse-charge invoices report value but no tax in 3.1(a). |

Document kinds: `tax_invoice`, or `bill_of_supply` for composition dealers and documents with only untaxed lines.

### Rounding policies

- `line`: every component of every line is rounded; the breakup sums the lines.
- `invoice`: each (head, rate) group is taxed once on the summed taxable value and shared back to the lines by taxable weight (largest remainder), so the breakup carries one rounding per group. Specific cess stays per line. The two policies differ by at most one paisa per line and group.

### GSTR-3B set-off

`settleGstLiability({ outward, reverseCharge, itc })` settles each head in the order the CGST Act prescribes:

1. Reverse-charge tax (3.1(d)) is paid in cash: the credit ledger pays output tax only, which excludes it (sections 2(82), 49(4)). Its credit, claimed in the same return, sets off the outward tax.
2. IGST credit goes first, and fully, against IGST, then against CGST and SGST (section 49(5)(a), section 49A, rule 88A). The law leaves the CGST/SGST split open; the split covers first what each head's own credit cannot, which minimises cash.
3. CGST credit against CGST then IGST; SGST credit against SGST then IGST; never CGST for SGST or the reverse.
4. Cess credit against cess only.

Per head the result carries `output` (outward plus reverse-charge tax), `itc`, `netPayable` (cash) and `carriedForward`. A negative head (credit notes above supplies) owes nothing and is not credit. Property tests compare the cash with a brute force over every split the law allows.

### Amount in words

Indian system (hundred, thousand, lakh, crore), English: `Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise Seventy Eight Only`; Hindi (Devanagari): `एक लाख तेईस हज़ार चार सौ छप्पन रुपये और अठहत्तर पैसे मात्र`. `parseAmountInWordsEnglish` inverts the English form for the property test. Amounts at or above 10^16 major units are refused (`TAX_AMOUNT_TOO_LARGE`).

## Ports

| Port | Purpose | Adapters |
| --- | --- | --- |
| `TaxCalculator` | `calculate(TaxInput) → Result<TaxResult>` for one country | `IndianGstCalculator`, `NoTaxCalculator`; `taxCalculatorContract` is the shared suite |
| `WithholdingCalculator` | TDS/TCS on top of GST | `NoOpWithholdingCalculator` (`TODO(later-tds-tcs)`) |
| `HsnRepository` | `findByCode`, `findByCodes`, `suggest` | `InMemoryHsnRepository` (seeded), `SupabaseHsnRepository` (`hsn_master`, `tax_suggest_hsn`) |
| `RateScheduleRepository` | `rateFor(code, date)`, `list(filter)`, `upsert(entry, {closePrevious})`, `upsertMany(entries, {closePrevious})` (in order, all or nothing) | `InMemoryRateScheduleRepository` (seeded), `SupabaseRateScheduleRepository` (`gst_rate_schedule`, `tax_rate_for`, `tax_admin_upsert_rate`, `tax_admin_upsert_rates`) |
| `GstLedgerRepository` | `upsert`, `reverse(org, ref, LedgerReversal)`, `findByDocument`, `listByPeriod` | `InMemoryGstLedgerRepository`, `SupabaseGstLedgerRepository` (`tax_ledger_upsert`, `tax_ledger_reverse`, reads under RLS) |
| `CounterpartyGstinLookup` | customer / vendor GSTIN for a document | `InMemoryCounterpartyGstinLookup`, `SupabaseCounterpartyGstinLookup` (`tax_counterparty_gstin`, `to_regclass`-guarded until customers and purchasing exist) |

Contract suites in `src/infrastructure/__contracts__` run against both adapters of every port; the Supabase adapters run over `FakeSupabase`, a scripted stand-in that reproduces the query semantics (including PostgREST's silent `max_rows` cap of 1000) and each `tax_*` function. The suites import Vitest, so they are not in the runtime entry: test code imports them from `@pravah/tax/testing` (ADR-0085). `createSeededFakeSupabase()` is exported for other modules' tests.

Reads that must see every row (a period's ledger, the whole schedule) page by the unique `id` (keyset, 500 per request) until a page comes back empty, then sort in memory by date, number and id: a return built from a truncated read would under-report tax.

## Use cases and queries

| Use case | Access | Notes |
| --- | --- | --- |
| `CalculateTaxPreview` | any signed-in user | Validates the DTO, fills missing rates from the schedule on the document date (then the master default; `TAX_RATE_NOT_FOUND` otherwise), runs the regime for `countryCode` (default IN) |
| `GetGstr1(period)`, `GetGstr3b(period)`, `GetHsnSummary(period)` | `report.view` or `ledger.view` | Ledger rows of the organization for the month → builders → DTOs |
| `ExportGstr1Json(period, gstin)` | `report.export` and (`report.view` or `ledger.view`) | GSTIN validated (check digit); JSON for the GSTN offline tool. RLS serves the ledger to viewers only, so an export-only role is refused rather than handed an empty return |
| `ListTaxRates({hsnSac?, onDate?, includeExpired?})` | public | Schedule entries plus the standard slabs |
| `SuggestHsn({query, limit})` | public | Type-ahead |
| `AdminUpdateRateSchedule({entries, closePrevious})` | platform admin | Validates every entry, then upserts the batch atomically (`upsertMany`, one `tax_admin_upsert_rates` transaction): a rate notification lands whole or not at all; overlaps are `TAX_RATE_OVERLAP` |

Event handlers (worker, service role): `tax.invoice-issued`, `tax.invoice-voided`, `tax.credit-note-issued`, `tax.vendor-bill-recorded`. The issue, credit note and bill handlers refuse a non-INR document with `TAX_CURRENCY_MISMATCH` (the worker retries, then parks it) instead of writing a row that would break every return of its period.

## State machine

The ledger row is append-then-reverse; the calculator is pure. Delivery is at least once and not ordered (ADR-0004), so a void may arrive first.

```mermaid
stateDiagram-v2
  [*] --> recorded: InvoiceIssued / CreditNoteIssued / VendorBillRecorded (tax_ledger_upsert)
  [*] --> parked: InvoiceVoided before its invoice (tax_ledger_reverse inserts a reversed placeholder)
  recorded --> recorded: redelivered or re-issued event (amounts replaced, id kept)
  recorded --> reversed: InvoiceVoided (tax_ledger_reverse)
  parked --> reversed: InvoiceIssued lands (amounts filled in, id and reversal kept)
  reversed --> reversed: any later replay or void (reversal never cleared)
  reversed --> [*]
```

## Main flow

```mermaid
sequenceDiagram
  participant S as sales (InvoiceIssued)
  participant W as event-worker
  participant H as tax.invoice-issued
  participant G as CounterpartyGstinLookup
  participant DB as Postgres (tax_ledger_upsert)
  participant Q as GetGstr1 / GetGstr3b / GetHsnSummary
  S->>W: InvoiceIssued {lines, taxBreakup, placeOfSupply, reverseCharge}
  W->>H: dispatch (idempotent per event id)
  H->>G: customerGstin(org, customerId)
  G-->>H: GSTIN or null
  H->>H: ledgerEntryFromInvoiceIssued: period (IST), buckets by rate, category, HSN lines
  H->>DB: rpc tax_ledger_upsert(entry) (on conflict (document_type, document_id) do update)
  DB-->>H: row
  Note over Q,DB: later, a report viewer
  Q->>DB: select gst_ledger where organization_id and period, paged by id (RLS: report.view | ledger.view)
  Q->>Q: buildGstr1Summary / buildGstr3bSummary / buildHsnSummary
  Q-->>Q: DTO
```

Invoice preview: the editor calls `CalculateTaxPreview` with the lines; the regime computes the components and the breakup the sales module copies onto the issued invoice (`taxBreakup` in `InvoiceIssued`), so the ledger and the invoice always agree.

## Tables and RLS

| Table | Purpose | RLS |
| --- | --- | --- |
| `hsn_master` | code pk, description, default rate/cess bp, generated `is_service`, `chapter` | select: authenticated (all columns) and anon (reference columns only: column grants hide `created_by`/`updated_by`); all: platform admins |
| `gst_rate_schedule` | effective-dated rates, `version`, exclusion constraint on (hsn_sac, daterange) | select: authenticated and anon (reference columns only); all: platform admins (and `tax_admin_upsert_rate(s)`) |
| `gst_ledger` | per-document heads, `rate_buckets` and `hsn_lines` jsonb, `reversed_by/at`, unique (document_type, document_id), `check (currency = 'INR')` | select: members with `report.view` or `ledger.view`; insert/update/delete revoked from users, everything from anon (worker functions only) |

Indexes: `hsn_master_description_trgm_idx` (gin trigram), `hsn_master_code_pattern_idx`, `gst_rate_schedule_hsn_sac_effective_from_idx` (equality probes of `tax_rate_for`), `gst_ledger_organization_id_period_id_idx (organization_id, period, id)` (the keyset-paged period read).

SQL functions:

| Function | Who | Notes |
| --- | --- | --- |
| `tax_rate_for(code, date) → jsonb` | anon, authenticated | Probes every 2–8 digit prefix of the code on the index; returns the public columns only |
| `tax_suggest_hsn(query, limit) → table` | anon, authenticated | Public columns only; limit capped at 50 |
| `tax_admin_upsert_rate(id, hsn_sac, rate_bp, cess_bp, from, to, description, close_previous) → jsonb` | authenticated (checks `app.is_platform_admin()`) | One entry |
| `tax_admin_upsert_rates(entries jsonb, close_previous) → jsonb` | authenticated (checks `app.is_platform_admin()`) | 1–500 entries in order in one transaction: all or nothing |
| `tax_ledger_upsert(jsonb) → jsonb` | service role | On conflict updates the amounts, keeps the id and the reversal; a document of another organization raises `CONFLICT` |
| `tax_ledger_reverse(org, type, id, reversed_by, period, occurred_at) → boolean` | service role | Marks the row, or parks a reversed placeholder when the document has not arrived; false when already reversed or another organization's |
| `tax_counterparty_gstin(org, kind, id) → text` | service role | `to_regclass`-guarded read of `customers` / `vendors` |

Every function is `security definer` with `search_path = public`. Execute is revoked from `public` and by name from `anon` (admin functions) or `anon, authenticated` (worker functions), because Supabase's default privileges grant it to the API roles; the worker functions also refuse any API role in their body, should a grant ever leak. Functions raise `CODE: message`; `mapSupabaseError` maps the code (`FORBIDDEN`, `CONFLICT`, `TAX_RATE_OVERLAP`, `TAX_INVALID_HSN`, `TAX_INVALID_RATE`, `TAX_INVALID_PERIOD`, `VALIDATION_FAILED`), RLS denials (42501) to Forbidden and exclusion violations (23P01) to `TAX_RATE_OVERLAP`.

No new permission keys: reports reuse `report.view` / `ledger.view` / `report.export`; schedule writes are platform-admin.

## Events

Published: none (the ledger is a read model; accounting posts from the invoice breakup).

Consumed: `InvoiceIssued`, `InvoiceVoided`, `CreditNoteIssued` (sales), `VendorBillRecorded` (purchasing). Handlers upsert `gst_ledger` rows; a void sets `reversed_by` to the voiding event id, or parks a reversed placeholder when it arrives before the invoice.

Derivations the events force (coordination points for sales and purchasing):

- Lines carry one `taxAmount` and no rate, so the HSN summary derives each line's rate from the implied rate snapped to the document's buckets, splits GST evenly between CGST and SGST intra-state, and gives cess its proportional share.
- Events carry no counterparty GSTIN; the lookup port reads customers / vendors.
- Nil-rated vs exempt is read from the breakup (0% GST heads vs NONE); non-GST supplies report under exempt until lines carry a supply type.
- Credit notes carry no place of supply; they inherit it, the GSTIN and the section from the invoice's ledger row.
- Vendor bills carry no place of supply; the row stores null (not needed for ITC).
- Events carry no exchange rate, so the ledger takes rupee documents only (`TODO(later-multi-currency)`).
- A void that lands in a later month than the issue still removes the invoice from the issue month's return; the credit-note route is the compliant way to reverse a filed invoice.

## Extension points

- New country: `registry.register('AE', () => new UaeVatCalculator())`; nothing else changes (`TaxCalculator` port; the new regime must pass `taxCalculatorContract` from `@pravah/tax/testing`).
- Withholding: implement `WithholdingCalculator` and pass it to `createDefaultTaxRegimeRegistry({ withholding })` (`TODO(later-tds-tcs)`).
- Rate changes: data through `AdminUpdateRateSchedule`; the preview picks the rate for the document date.
- Returns in other formats (GSTR-1 CSV, Tally): new exporters over `Gstr1Summary`; `exportGstr1Json` is the first.
- `debit_note` is already a ledger document type for when sales publishes debit notes.

## Open items

- `TODO(later-tds-tcs)`: real TDS/TCS rules behind `WithholdingCalculator` (`src/domain/withholding.ts`).
- `TODO(later-gstn-format-verify)`: verify the GSTN offline-tool JSON details before the first live filing (`src/domain/gstr1-export.ts`): version/hash fields, `inv_typ`, `typ: 'OE'`, whether a B2CS row may be negative, `exp_typ`, CDNUR `typ`, UQC vocabulary, whether table 12 nets notes.
- `TODO(later-multi-currency)`: convert foreign-currency documents at their rate once sales and purchasing publish it (`src/domain/ledger-currency.ts`).
- Seeded rates follow the September 2025 rationalisation from memory and are indicative; the schedule is data and admins correct it.
