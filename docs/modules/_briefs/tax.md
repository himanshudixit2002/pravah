# tax brief

Wave 1 · `@pravah/tax` · migration `20261021010900_tax.sql` · pgTAP `supabase/tests/tax.sql` · LLD `docs/modules/tax.md` · ADR range 0085-0089

## Scope (SPEC: Tax engine; GST-compliant invoices; GST reports)

`TaxCalculator` port with `IndianGstCalculator` first: CGST+SGST intra-state, IGST inter-state (place of supply vs supplier state), cess (ad valorem and specific per unit), composition scheme (no tax charged, bill of supply), exempt and nil-rated supplies, reverse charge flag (tax computed but payable by recipient), tax-inclusive and exclusive pricing, line-level or invoice-level rounding (configurable), invoice rounding to the rupee with round-off line, TDS/TCS hooks (ports with no-op defaults and `TODO(later-tds-tcs)`), amount in words (Indian system: lakh/crore, English and Hindi), HSN/SAC master lookup with default rates, GST rate schedule as data (effective-dated), GSTR-1 and GSTR-3B summary builders and HSN summary from invoice/credit-note event data (read models), export formats (JSON matching the GSTN offline tool schema v2.x for GSTR-1 B2B/B2C/HSN sections as currently documented; verify against your knowledge and mark unverifiable details with `TODO(later-gstn-format-verify)` in one place).

## Depends on

Foundation. Consumed by: sales, purchasing, accounting (tax breakup), reporting.

## Public API (minimum)

- `TaxCalculator` port: `calculate(input: TaxInput): Result<TaxResult>` where `TaxInput = { supplierStateCode, placeOfSupplyStateCode, isComposition, reverseCharge, rounding: 'line'|'invoice', lines: [{ lineId, taxableAmountOrPrice: Money, quantity: Quantity, rateBasisPoints, cessBasisPoints, cessPerUnit?: Money, isInclusive, supplyType: 'taxable'|'exempt'|'nil_rated'|'non_gst' }] }` and `TaxResult = { lines: [{ lineId, taxableAmount, taxes: [{ type: CGST|SGST|IGST|CESS, rateBasisPoints, amount }], total }], breakup: TaxBreakupLine[] (grouped by type+rate), taxTotal, grandTotal, roundOff, totalInWords }`. Implement `IndianGstCalculator`; provide a `NoTaxCalculator` (other countries later) and the shared contract suite (`taxCalculatorContract`) that any regime must pass (totals balance, no negative tax, determinism, inclusive/exclusive consistency).
- `TaxRegimeRegistry`: `register('IN', factory)`, `forCountry(code)`; new regime = new registration (open/closed).
- `amountInWords(money, locale)`: English ("Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise Seventy Eight Only") and Hindi (Devanagari words); property test: parses back for a numeric range via an inverse table for English.
- `HsnRepository` with seeded master (a representative set of ~150 common HSN/SAC codes with descriptions and default rates across chapters: food, textiles, electronics, services 99xx) + `suggestHsn(query)`.
- GST read models: `Gstr1Summary`, `Gstr3bSummary`, `HsnSummary` builders as pure functions over `InvoiceIssued`/`CreditNoteIssued`/`VendorBillRecorded` payload arrays, and Supabase queries over the `gst_ledger` table your handlers maintain.
- Event handlers: `InvoiceIssued`, `InvoiceVoided`, `CreditNoteIssued`, `VendorBillRecorded` → upsert rows in `gst_ledger` (output and input tax by period).
- Use cases: `CalculateTaxPreview`, `GetGstr1(period)`, `GetGstr3b(period)`, `GetHsnSummary(period)`, `ExportGstr1Json(period)`, `ListTaxRates`, `AdminUpdateRateSchedule`.
- Contracts: `TaxInputDto`, `TaxResultDto`, `GstPeriodInput`, summary DTOs.

## Tables

- `gst_rate_schedule` (id, hsn_sac, rate_bp, cess_bp, effective_from, effective_to, description, is_service).
- `hsn_master` (code pk, description, default_rate_bp, is_service, chapter).
- `gst_ledger` (id, organization_id, period 'YYYY-MM', document_type invoice|credit_note|vendor_bill|debit_note, document_id, document_number, counterparty_gstin, place_of_supply, supply_category b2b|b2cl|b2cs|export|nil|exempt, taxable_minor, cgst_minor, sgst_minor, igst_minor, cess_minor, total_minor, currency, occurred_at, reversed_by uuid; unique (document_type, document_id)).

## RLS

Rate schedule and HSN master: readable by all authenticated and anon; platform admin writes. `gst_ledger`: org members with `report.view`/`ledger.view`; inserts via handlers (service role).

## Tests (near-100% coverage required)

Intra vs inter state, rate table (0/0.25/3/5/12/18/28), cess ad valorem and specific, inclusive pricing back-calculation (price 118 inclusive @18% → taxable 100), composition, exempt/nil, reverse charge, rounding line vs invoice with property tests (sum of lines equals breakup; grand total = taxable + tax + roundOff; |roundOff| ≤ 50 paise), amount in words table + property, GSTR summaries from fixtures, registry extension. pgTAP: isolation for gst_ledger, rate lookup by date, unique document constraint.
