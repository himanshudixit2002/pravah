# Add a tax regime

How to make Pravah calculate tax for another country without touching the code that consumes tax. The tax module is finished; read its design first: [docs/modules/tax.md](../modules/tax.md). The running example is a flat 5% VAT for the United Arab Emirates (`AE`); the rules are illustrative, not tax advice.

## How it fits

- `TaxCalculator` (`packages/modules/tax/src/domain/ports.ts`) is the port: a `countryCode` (ISO 3166-1 alpha-2) and a pure, synchronous `calculate(input: TaxInput): Result<TaxResult, DomainError>`. Every rate is already on the input; the calculator does no I/O.
- `TaxRegimeRegistry` (`packages/modules/tax/src/domain/tax-regime-registry.ts`) maps country codes to calculator factories. A country is a `register` call, never a `switch`.
- `createDefaultTaxRegimeRegistry()` (`packages/modules/tax/src/infrastructure/factories.ts`) registers India (`IndianGstCalculator`). `createTaxModule`, `createSupabaseTax` and `createInMemoryTax` accept a `regimes` option to replace it.
- `CalculateTaxPreviewUseCase` (`packages/modules/tax/src/application/calculate-tax-preview.ts`) picks the regime from the request's `countryCode` (`TaxInputDtoSchema`, default `IN`) and calls `regimes.forCountry(code)`; an unknown country is `TAX_REGIME_NOT_REGISTERED`.
- `NoTaxCalculator` (`packages/modules/tax/src/domain/no-tax-calculator.ts`) is the smallest complete implementation: start from it.

## 1. Write the calculator

Put a regime the team maintains next to the Indian one, in `packages/modules/tax/src/domain/<country>-<tax>-calculator.ts` (here `uae-vat-calculator.ts`), with unit tests beside it, and export it from `packages/modules/tax/src/index.ts`. A regime maintained elsewhere can live in its own package that depends on `@pravah/tax` and imports only its public API; then nothing in the tax package changes at all.

Rules the domain layer enforces (ESLint): import only `@pravah/kernel`, `@pravah/events` and sibling files; money is the kernel `Money` (bigint minor units), never a float; return `Result`, throw only for programmer errors.

```ts
import { Money, ok, type DomainError, type Result } from '@pravah/kernel';
import { amountInWords } from './amount-in-words';
import { type TaxCalculator } from './ports';
import { type TaxInput, type TaxLineResult, type TaxResult } from './tax-types';
import { validateTaxInput } from './validate-input';

const VAT_BASIS_POINTS = 500n; // 5%
const BP = 10_000n;

/** Half-up rounding of amount × rate / 10 000 in minor units. */
function percentOf(minor: bigint, basisPoints: bigint): bigint {
  return (minor * basisPoints * 2n + BP) / (2n * BP);
}

export class UaeVatCalculator implements TaxCalculator {
  readonly countryCode = 'AE';

  calculate(input: TaxInput): Result<TaxResult, DomainError> {
    const valid = validateTaxInput(input); // the shared contract requires the same validation
    if (!valid.ok) return valid;
    const currency = input.lines[0]?.taxableAmountOrPrice.currency.code ?? 'AED';
    const lines: TaxLineResult[] = input.lines.map((line) => {
      const rate = line.supplyType === 'taxable' ? VAT_BASIS_POINTS : 0n;
      const price = line.taxableAmountOrPrice.amount;
      // An inclusive price already contains the VAT: taxable = price × 10 000 / (10 000 + rate).
      const taxableMinor = line.isInclusive ? (price * BP * 2n + (BP + rate)) / (2n * (BP + rate)) : price;
      const taxMinor = line.isInclusive ? price - taxableMinor : percentOf(taxableMinor, rate);
      const taxableAmount = Money.of(taxableMinor, currency);
      const taxAmount = Money.of(taxMinor, currency);
      return {
        lineId: line.lineId,
        supplyType: line.supplyType,
        hsnSac: line.hsnSac ?? null,
        quantity: line.quantity,
        taxableAmount,
        taxes: rate === 0n ? [] : [{ taxType: 'VAT', rateBasisPoints: rate, ratePercent: '5', amount: taxAmount }],
        taxAmount,
        total: taxableAmount.add(taxAmount),
      };
    });
    return ok(summarise(input, lines, currency));
  }
}

// summarise(input, lines, currency): TaxResult is yours to write. Group the line taxes into the breakup
// by (taxType, rate), sum taxable, tax and subtotal, round the grand total to the major unit with a
// round-off line (unless input.roundTotal is false), and spell it with amountInWords: NoTaxCalculator
// shows the whole shape in forty lines.
```

What the result must satisfy is the contract in step 3: lines, breakup and totals balance, the round-off is at most half a major unit, nothing is negative for non-negative input, an inclusive price is taxable plus tax, the same input gives the same output, and malformed input comes back as an error `Result`. Use `TaxType` `'VAT'` for the component: it is already in `TAX_TYPES`, and accounting already posts it to the `vat_output` system account (`packages/modules/accounting/src/domain/account-mapping.ts`). A regime that needs a head that does not exist yet (a sales tax, a provincial tax) has to add it to `TAX_TYPES` and to accounting's `taxOutput` mapping: that is a change to both modules, so write an ADR in the tax range (0085-0089) first.

## 2. Register it in every composition root

The registry is built where the app is wired, so every runtime has to register the same regimes:

```ts
import { asSupabaseLike, createDefaultTaxRegimeRegistry, createSupabaseTax, UaeVatCalculator } from '@pravah/tax';

const regimes = createDefaultTaxRegimeRegistry();             // India
const added = regimes.register('AE', () => new UaeVatCalculator());
if (!added.ok) throw new Error(added.error.message);          // a duplicate registration is a wiring bug

const tax = createSupabaseTax({ client: asSupabaseLike(supabase), regimes, ids, clock, logger });
```

| Runtime | Composition root |
| --- | --- |
| Web | `apps/web/src/server/modules/tax.ts` (`wireTax`), registered in `apps/web/src/server/container.ts` |
| Mobile | `apps/mobile/src/lib/container.ts` |
| Edge Functions and worker | `supabase/functions/_shared/container.ts` |
| Tests and demos | `createInMemoryTax({ regimes })` |

The web and mobile roots are being built by the shell items and the worker root by the edge-functions item; the paths are the ones their briefs fix.

## 3. Prove it with the shared contract

Every regime must pass `taxCalculatorContract`, published for test code as `@pravah/tax/testing` (ADR-0085). Inside the tax package, import it from `../infrastructure/__contracts__` instead, as `packages/modules/tax/src/infrastructure/adapters.test.ts` does for `IndianGstCalculator` and `NoTaxCalculator`:

```ts
import { describeContract } from '@pravah/testing';
import { taxCalculatorContract } from '@pravah/tax/testing';
import { UaeVatCalculator } from './uae-vat-calculator';

describeContract('TaxCalculator', () => new UaeVatCalculator(), taxCalculatorContract, 'UaeVatCalculator');
```

Add regime-specific unit tests (rates, exempt and zero-rated lines, inclusive prices, rounding) and a fast-check property for rounding, as `indian-gst-calculator.test.ts` does. Then:

```bash
pnpm --filter @pravah/tax typecheck
pnpm --filter @pravah/tax lint
pnpm --filter @pravah/tax test
```

## 4. Limits of today's port (read before promising a country)

The port was designed with GST as its first regime, and some of that shape shows:

- **Input shape.** `TaxInput` carries `supplierStateCode`, `placeOfSupplyStateCode`, `isComposition` and `reverseCharge`, and the request DTO requires two-digit GST state codes (`StateCodeSchema` in `packages/modules/tax/src/contracts/common.ts`). `validateTaxInput` checks them against the Indian list, and the contract feeds documents with state `27` and expects `zz` to be refused. A country without regions (like the VAT example) can ignore these fields; a country whose tax depends on regions needs a more general input first (an ADR and a contract change).
- **Rates.** `CalculateTaxPreview` fills a missing rate from the Indian GST rate schedule and HSN master. For another country, send explicit `rateBasisPoints` on every line until a per-country schedule exists.
- **Words.** `amountInWords` speaks the Indian system (lakh, crore) in English and Hindi. The contract only requires a non-empty `totalInWords`; give the regime its own formatter if the country's documents need words.
- **GST ledger and returns.** `gst_ledger`, GSTR-1, GSTR-3B and the HSN summary are Indian read models, and their event handlers refuse documents in any currency but INR (`TAX_CURRENCY_MISMATCH`; multi-currency is tracked as the `later-multi-currency` TODO), so the worker would retry and then park every non-INR invoice event. Before a business outside India can issue invoices, the handlers need to skip organizations that are not registered for GST, and the country needs its own return builders.
- **Which country an organization uses** is not stored yet (organizations have `currency`, `locale` and an Indian `state_code`); the caller passes `countryCode`.

## Checklist

- [ ] Calculator in `packages/modules/tax/src/domain/` (or its own package), exported through the public API.
- [ ] `taxCalculatorContract` passes, plus regime unit and property tests.
- [ ] Registered in the web, mobile and worker composition roots.
- [ ] Accounting maps every `TaxType` the regime emits (`taxOutput` in `account-mapping.ts`).
- [ ] The limits in section 4 are resolved or explicitly accepted for the launch market.
- [ ] `docs/modules/tax.md` "Extension points" lists the new regime.
