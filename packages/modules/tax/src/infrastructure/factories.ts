import { type AnyEventHandler } from '@pravah/events';
import {
  CryptoIdGenerator,
  noopLogger,
  systemClock,
  type Clock,
  type IdGenerator,
  type Logger,
} from '@pravah/kernel';
import { AdminUpdateRateScheduleUseCase } from '../application/admin-update-rate-schedule';
import { CalculateTaxPreviewUseCase } from '../application/calculate-tax-preview';
import { ExportGstr1JsonUseCase } from '../application/export-gstr1-json';
import { GetGstr1Query } from '../application/get-gstr1';
import { GetGstr3bQuery } from '../application/get-gstr3b';
import { GetHsnSummaryQuery } from '../application/get-hsn-summary';
import { createTaxHandlers, type HandlerDeps } from '../application/handlers';
import { ListTaxRatesQuery } from '../application/list-tax-rates';
import { SuggestHsnQuery } from '../application/suggest-hsn';
import { hsnMasterEntries, rateScheduleSeed } from '../domain/hsn-master-data';
import { INDIA_COUNTRY_CODE, IndianGstCalculator } from '../domain/indian-gst-calculator';
import {
  type CounterpartyGstinLookup,
  type GstLedgerRepository,
  type HsnRepository,
  type RateScheduleRepository,
} from '../domain/ports';
import { TaxRegimeRegistry } from '../domain/tax-regime-registry';
import { type WithholdingCalculator } from '../domain/withholding';
import { InMemoryGstLedgerRepository } from './in-memory/gst-ledger-repository';
import { InMemoryCounterpartyGstinLookup } from './in-memory/gstin-lookup';
import { InMemoryHsnRepository } from './in-memory/hsn-repository';
import { InMemoryRateScheduleRepository } from './in-memory/rate-schedule-repository';
import { type SupabaseLike } from './supabase/client';
import { FakeSupabase } from './supabase/fake-supabase';
import { SupabaseGstLedgerRepository } from './supabase/gst-ledger-repository';
import { SupabaseCounterpartyGstinLookup } from './supabase/gstin-lookup';
import { SupabaseHsnRepository } from './supabase/hsn-repository';
import { SupabaseRateScheduleRepository } from './supabase/rate-schedule-repository';

export interface RegistryOptions {
  /** TDS/TCS hook for the Indian regime; defaults to the no-op. */
  readonly withholding?: WithholdingCalculator | undefined;
}

/** India registered; another country is one more `register` call in the composition root. */
export function createDefaultTaxRegimeRegistry(options: RegistryOptions = {}): TaxRegimeRegistry {
  const registry = new TaxRegimeRegistry();
  registry.register(
    INDIA_COUNTRY_CODE,
    () => new IndianGstCalculator({ withholding: options.withholding }),
  );
  return registry;
}

/** Everything the module needs; the composition root provides adapters, the module wires the rest. */
export interface TaxModuleDeps {
  readonly hsn: HsnRepository;
  readonly rates: RateScheduleRepository;
  readonly ledger: GstLedgerRepository;
  readonly gstins: CounterpartyGstinLookup;
  readonly ids: IdGenerator;
  readonly regimes?: TaxRegimeRegistry | undefined;
  readonly clock?: Clock | undefined;
  readonly logger?: Logger | undefined;
  /** Business time zone for period assignment and export dates; defaults to IST. */
  readonly timeZone?: string | undefined;
}

export interface TaxModule {
  readonly regimes: TaxRegimeRegistry;
  readonly useCases: {
    readonly calculateTaxPreview: CalculateTaxPreviewUseCase;
    readonly exportGstr1Json: ExportGstr1JsonUseCase;
    readonly adminUpdateRateSchedule: AdminUpdateRateScheduleUseCase;
  };
  readonly queries: {
    readonly getGstr1: GetGstr1Query;
    readonly getGstr3b: GetGstr3bQuery;
    readonly getHsnSummary: GetHsnSummaryQuery;
    readonly listTaxRates: ListTaxRatesQuery;
    readonly suggestHsn: SuggestHsnQuery;
  };
  /** Register these with the event dispatcher of the worker. */
  readonly handlers: readonly AnyEventHandler[];
  readonly handlerDeps: HandlerDeps;
}

export function createTaxModule(deps: TaxModuleDeps): TaxModule {
  const regimes = deps.regimes ?? createDefaultTaxRegimeRegistry();
  const handlerDeps: HandlerDeps = {
    ledger: deps.ledger,
    gstins: deps.gstins,
    timeZone: deps.timeZone,
    logger: deps.logger ?? noopLogger,
  };
  return {
    regimes,
    useCases: {
      calculateTaxPreview: new CalculateTaxPreviewUseCase({
        regimes,
        rates: deps.rates,
        hsn: deps.hsn,
      }),
      exportGstr1Json: new ExportGstr1JsonUseCase({ ledger: deps.ledger, timeZone: deps.timeZone }),
      adminUpdateRateSchedule: new AdminUpdateRateScheduleUseCase({
        rates: deps.rates,
        ids: deps.ids,
      }),
    },
    queries: {
      getGstr1: new GetGstr1Query({ ledger: deps.ledger }),
      getGstr3b: new GetGstr3bQuery({ ledger: deps.ledger }),
      getHsnSummary: new GetHsnSummaryQuery({ ledger: deps.ledger }),
      listTaxRates: new ListTaxRatesQuery({ rates: deps.rates }),
      suggestHsn: new SuggestHsnQuery({ hsn: deps.hsn }),
    },
    handlers: createTaxHandlers(handlerDeps),
    handlerDeps,
  };
}

export interface InMemoryTaxOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly logger?: Logger | undefined;
  readonly regimes?: TaxRegimeRegistry | undefined;
  readonly timeZone?: string | undefined;
}

export interface InMemoryTax extends TaxModule {
  readonly fakes: {
    readonly hsn: InMemoryHsnRepository;
    readonly rates: InMemoryRateScheduleRepository;
    readonly ledger: InMemoryGstLedgerRepository;
    readonly gstins: InMemoryCounterpartyGstinLookup;
  };
}

/** The whole module on fakes with the seeded master and schedule: tests, demos and other modules' tests. */
export function createInMemoryTax(options: InMemoryTaxOptions = {}): InMemoryTax {
  const clock = options.clock ?? systemClock;
  const fakes = {
    hsn: new InMemoryHsnRepository(),
    rates: new InMemoryRateScheduleRepository({ clock, timeZone: options.timeZone }),
    ledger: new InMemoryGstLedgerRepository(),
    gstins: new InMemoryCounterpartyGstinLookup(),
  };
  const module = createTaxModule({
    ...fakes,
    ids: options.ids ?? new CryptoIdGenerator(),
    clock,
    logger: options.logger,
    regimes: options.regimes,
    timeZone: options.timeZone,
  });
  return { ...module, fakes };
}

export interface SupabaseTaxOptions {
  readonly client: SupabaseLike;
  readonly ids?: IdGenerator | undefined;
  readonly clock?: Clock | undefined;
  readonly logger?: Logger | undefined;
  readonly regimes?: TaxRegimeRegistry | undefined;
  readonly timeZone?: string | undefined;
}

/** Production wiring over a supabase-js client (service role for the worker, user session for the apps). */
export function createSupabaseTax(options: SupabaseTaxOptions): TaxModule {
  const db = options.client;
  return createTaxModule({
    hsn: new SupabaseHsnRepository(db),
    rates: new SupabaseRateScheduleRepository(db, {
      clock: options.clock,
      timeZone: options.timeZone,
    }),
    ledger: new SupabaseGstLedgerRepository(db),
    gstins: new SupabaseCounterpartyGstinLookup(db),
    ids: options.ids ?? new CryptoIdGenerator(),
    clock: options.clock,
    logger: options.logger,
    regimes: options.regimes,
    timeZone: options.timeZone,
  });
}

/** A FakeSupabase pre-loaded with the seeded master and schedule, for adapter tests in any package. */
export function createSeededFakeSupabase(): FakeSupabase {
  return new FakeSupabase({ hsn: hsnMasterEntries(), rates: rateScheduleSeed() });
}
