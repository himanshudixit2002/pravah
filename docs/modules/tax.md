# tax

Wave 1 · `@pravah/tax` · migration `20261021010900_tax.sql` · pgTAP `supabase/tests/tax.sql` · ADR range 0085-0089 (none needed yet)

## Responsibilities

The tax engine and the GST read models. It owns:

- the `TaxCalculator` port and `IndianGstCalculator`: CGST + SGST intra-state, IGST inter-state (including exports to place of supply `96`), compensation cess ad valorem and per unit, composition scheme (bill of supply, no tax), exempt / nil-rated / non-GST supplies, reverse charge (computed, payable by the recipient), tax-inclusive and exclusive prices, line-level or invoice-level rounding, rounding of the total to the rupee with a round-off line, TDS/TCS hooks (`WithholdingCalculator`, no-op today), amount in words in English and Hindi;
- `TaxRegimeRegistry`: a country is a registration, never a switch statement (`NoTaxCalculator` is the placeholder regime);
- the HSN/SAC master (~180 seeded codes across food, textiles, electronics, vehicles, services) with `suggestHsn`, and the effective-dated GST rate schedule as data that platform admins change without a deploy;
- the `gst_ledger`: one row per sales or purchase document, maintained by event handlers and read by the return builders;
- GSTR-1, GSTR-3B and the HSN summary as pure functions over ledger rows (and so over event payload arrays), plus the GSTR-1 JSON for the GSTN offline tool.

It does **not** issue invoices, store GSTINs of customers or vendors (customers and purchasing do; a lookup port reads them), post journals (accounting consumes the breakup), or file returns.

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `TaxInput` / `TaxResult` | supplier state, place of supply, composition, reverse charge, rounding policy, lines (amount or inclusive price, quantity, rate bp, cess bp, cess per unit, supply type) → lines with components, breakup by (head, rate), totals, round-off, words | Exact bigint arithmetic; every rounding is half-up to the paisa. Σ line tax = Σ breakup tax = `taxTotal`; `grandTotal = subtotal + roundOff`, `|roundOff| ≤ 50 paise`; no component is negative for non-negative input; an inclusive line totals exactly its price under line rounding. State codes must be known; line ids unique; one currency; rates 0..100%. |
| `TaxComponent` | head (CGST/SGST/IGST/CESS/VAT/NONE), `rateBasisPoints` (whole), `ratePercent` (exact), amount | The halves of the 0.25% slab are 0.125%: `ratePercent` is exact, `rateBasisPoints` floors to 12. Groups key on `ratePercent`. One CESS component per line carries ad valorem plus specific cess. |
| `HsnEntry` | code (2–8 digits, pk), description, default rate and cess, `isService` (99xx), chapter | Codes are normalised (spaces removed). Suggestions rank exact code, code prefix, every query word present, partial words. |
| `RateScheduleEntry` | id, hsnSac (prefix or full code), rate bp, cess bp, `effectiveFrom`, `effectiveTo` (inclusive, null = current) | Ranges of one code never overlap (domain check and a `btree_gist` exclusion constraint). Lookup: the longest code that prefixes the product code, effective on the date; ties prefer the later start. `closePrevious` ends the open entry the day before the new one. |
| `GstLedgerEntry` | id (first event id), organization, period `YYYY-MM`, document type/id/number, counterparty id + GSTIN, place of supply, supply category, reverse charge, inter-state flag, heads, total, `rateBuckets` (per combined rate), `hsnLines`, `reversedBy` | Unique per (document type, document id). Replays keep the first id and never clear a reversal. Period is the document date in the business time zone (IST by default). Category: `export` (POS 96) → `b2b` (GSTIN) → `b2cl` (inter-state, unregistered, value > ₹1,00,000) → `b2cs`; zero-tax documents are `nil` (0% GST heads) or `exempt` (NONE heads). Exports keep 0% heads in the taxable kind (zero-rated, not nil-rated). |
| `Gstr1Summary`, `Gstr3bSummary`, `HsnSummary` | see builders | Built only from non-reversed rows of the period. Credit notes subtract, debit notes add. GSTR-3B set-off is per head without cross-utilisation; supplier-side reverse-charge invoices report value but no tax in 3.1(a). |

Document kinds: `tax_invoice`, or `bill_of_supply` for composition dealers and documents with only untaxed lines.

### Rounding policies

- `line`: every component of every line is rounded; the breakup sums the lines.
- `invoice`: each (head, rate) group is taxed once on the summed taxable value and shared back to the lines by taxable weight (largest remainder), so the breakup carries one rounding per group. Specific cess stays per line. The two policies differ by at most one paisa per line and group.

### Amount in words

Indian system (hundred, thousand, lakh, crore), English: `Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise Seventy Eight Only`; Hindi (Devanagari): `एक लाख तेईस हज़ार चार सौ छप्पन रुपये और अठहत्तर पैसे मात्र`. `parseAmountInWordsEnglish` inverts the English form for the property test. Amounts at or above 10^16 major units are refused (`TAX_AMOUNT_TOO_LARGE`).

## Ports

| Port | Purpose | Adapters |
| --- | --- | --- |
| `TaxCalculator` | `calculate(TaxInput) → Result<TaxResult>` for one country | `IndianGstCalculator`, `NoTaxCalculator`; `taxCalculatorContract` is the shared suite |
| `WithholdingCalculator` | TDS/TCS on top of GST | `NoOpWithholdingCalculator` (`TODO(later-tds-tcs)`) |
| `HsnRepository` | `findByCode`, `findByCodes`, `suggest` | `InMemoryHsnRepository` (seeded), `SupabaseHsnRepository` (`hsn_master`, `tax_suggest_hsn`) |
| `RateScheduleRepository` | `rateFor(code, date)`, `list(filter)`, `upsert(entry, {closePrevious})` | `InMemoryRateScheduleRepository` (seeded), `SupabaseRateScheduleRepository` (`gst_rate_schedule`, `tax_rate_for`, `tax_admin_upsert_rate`) |
| `GstLedgerRepository` | `upsert`, `reverse`, `findByDocument`, `listByPeriod` | `InMemoryGstLedgerRepository`, `SupabaseGstLedgerRepository` (`tax_ledger_upsert`, `tax_ledger_reverse`, reads under RLS) |
| `CounterpartyGstinLookup` | customer / vendor GSTIN for a document | `InMemoryCounterpartyGstinLookup`, `SupabaseCounterpartyGstinLookup` (`tax_counterparty_gstin`, `to_regclass`-guarded until customers and purchasing exist) |

Contract suites in `src/infrastructure/__contracts__` run against both adapters of every port; the Supabase adapters run over `FakeSupabase`, a scripted stand-in that reproduces the query semantics and each `tax_*` function. `createSeededFakeSupabase()` is exported for other modules' tests.

## Use cases and queries

| Use case | Access | Notes |
| --- | --- | --- |
| `CalculateTaxPreview` | any signed-in user | Validates the DTO, fills missing rates from the schedule on the document date (then the master default; `TAX_RATE_NOT_FOUND` otherwise), runs the regime for `countryCode` (default IN) |
| `GetGstr1(period)`, `GetGstr3b(period)`, `GetHsnSummary(period)` | `report.view` or `ledger.view` | Ledger rows of the organization for the month → builders → DTOs |
| `ExportGstr1Json(period, gstin)` | `report.export` | GSTIN validated (check digit); JSON for the GSTN offline tool |
| `ListTaxRates({hsnSac?, onDate?, includeExpired?})` | public | Schedule entries plus the standard slabs |
| `SuggestHsn({query, limit})` | public | Type-ahead |
| `AdminUpdateRateSchedule({entries, closePrevious})` | platform admin | Validates each entry, upserts; overlaps are `TAX_RATE_OVERLAP` |

Event handlers (worker, service role): `tax.invoice-issued`, `tax.invoice-voided`, `tax.credit-note-issued`, `tax.vendor-bill-recorded`.

## State machine

The ledger row is append-then-reverse; the calculator is pure.

```mermaid
stateDiagram-v2
  [*] --> recorded: InvoiceIssued / CreditNoteIssued / VendorBillRecorded (tax_ledger_upsert)
  recorded --> recorded: redelivered or re-issued event (amounts replaced, id kept)
  recorded --> reversed: InvoiceVoided (tax_ledger_reverse)
  reversed --> reversed: any later replay (reversal never cleared)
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
  Q->>DB: select gst_ledger where organization_id and period (RLS: report.view | ledger.view)
  Q->>Q: buildGstr1Summary / buildGstr3bSummary / buildHsnSummary
  Q-->>Q: DTO
```

Invoice preview: the editor calls `CalculateTaxPreview` with the lines; the regime computes the components and the breakup the sales module copies onto the issued invoice (`taxBreakup` in `InvoiceIssued`), so the ledger and the invoice always agree.

## Tables and RLS

| Table | Purpose | RLS |
| --- | --- | --- |
| `hsn_master` | code pk, description, default rate/cess bp, generated `is_service`, `chapter` | select: anon + authenticated; all: platform admins |
| `gst_rate_schedule` | effective-dated rates, `version`, exclusion constraint on (hsn_sac, daterange) | select: anon + authenticated; all: platform admins (and `tax_admin_upsert_rate`) |
| `gst_ledger` | per-document heads, `rate_buckets` and `hsn_lines` jsonb, `reversed_by/at`, unique (document_type, document_id) | select: members with `report.view` or `ledger.view`; insert/update/delete revoked from users (worker functions only) |

Indexes: `hsn_master_description_trgm_idx` (gin trigram), `hsn_master_code_pattern_idx`, `gst_rate_schedule_hsn_sac_effective_from_idx`, `gst_ledger_organization_id_period_idx (organization_id, period, occurred_at, document_number)`.

SQL functions: `tax_rate_for(code, date) → jsonb` and `tax_suggest_hsn(query, limit)` (anon, authenticated); `tax_admin_upsert_rate(...)` (authenticated, checks `app.is_platform_admin()`); `tax_ledger_upsert(jsonb)`, `tax_ledger_reverse(org, type, id, by)`, `tax_counterparty_gstin(org, kind, id)` (service role). Functions raise `CODE: message`; `mapSupabaseError` maps the code (`FORBIDDEN`, `TAX_RATE_OVERLAP`, `TAX_INVALID_HSN`, `TAX_INVALID_RATE`, `TAX_INVALID_PERIOD`, `VALIDATION_FAILED`), RLS denials (42501) to Forbidden and exclusion violations (23P01) to `TAX_RATE_OVERLAP`.

No new permission keys: reports reuse `report.view` / `ledger.view` / `report.export`; schedule writes are platform-admin.

## Events

Published: none (the ledger is a read model; accounting posts from the invoice breakup).

Consumed: `InvoiceIssued`, `InvoiceVoided`, `CreditNoteIssued` (sales), `VendorBillRecorded` (purchasing). Handlers upsert `gst_ledger` rows; a void sets `reversed_by` to the voiding event id.

Derivations the events force (coordination points for sales and purchasing):

- Lines carry one `taxAmount` and no rate, so the HSN summary derives each line's rate from the implied rate snapped to the document's buckets, splits GST evenly between CGST and SGST intra-state, and gives cess its proportional share.
- Events carry no counterparty GSTIN; the lookup port reads customers / vendors.
- Nil-rated vs exempt is read from the breakup (0% GST heads vs NONE); non-GST supplies report under exempt until lines carry a supply type.
- Credit notes carry no place of supply; they inherit it, the GSTIN and the section from the invoice's ledger row.
- Vendor bills carry no place of supply; the row stores null (not needed for ITC).
- A void that lands in a later month than the issue still removes the invoice from the issue month's return; the credit-note route is the compliant way to reverse a filed invoice.

## Extension points

- New country: `registry.register('AE', () => new UaeVatCalculator())`; nothing else changes (`TaxCalculator` port, `taxCalculatorContract`).
- Withholding: implement `WithholdingCalculator` and pass it to `createDefaultTaxRegimeRegistry({ withholding })` (`TODO(later-tds-tcs)`).
- Rate changes: data through `AdminUpdateRateSchedule`; the preview picks the rate for the document date.
- Returns in other formats (GSTR-1 CSV, Tally): new exporters over `Gstr1Summary`; `exportGstr1Json` is the first.
- `debit_note` is already a ledger document type for when sales publishes debit notes.

## Open items

- `TODO(later-tds-tcs)`: real TDS/TCS rules behind `WithholdingCalculator` (`src/domain/withholding.ts`).
- `TODO(later-gstn-format-verify)`: verify the GSTN offline-tool JSON details before the first live filing (`src/domain/gstr1-export.ts`): version/hash fields, `inv_typ`, `typ: 'OE'`, `exp_typ`, CDNUR `typ`, UQC vocabulary, whether table 12 nets notes.
- Seeded rates follow the September 2025 rationalisation from memory and are indicative; the schedule is data and admins correct it.
