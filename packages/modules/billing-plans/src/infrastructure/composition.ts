import { type AnyEventHandler, type EventPublisher } from '@pravah/events';
import {
  systemClock,
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type Logger,
} from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import {
  AdminOverrideSubscriptionUseCase,
  AdminUpdatePlanUseCase,
  CancelSubscriptionUseCase,
  ChangePlanUseCase,
  GetSubscriptionQuery,
  GetUpgradePromptQuery,
  GetUsageSummaryQuery,
  ListBillingInvoicesQuery,
  ListPlansUseCase,
  MarkPastDueUseCase,
  PreviewPlanChangeQuery,
  RecordPlatformPaymentUseCase,
  RecoverFromDunningUseCase,
  RenewSubscriptionUseCase,
  ReportLimitReachedUseCase,
  RunDueRenewalsUseCase,
  StartSubscriptionUseCase,
  createOrganizationCreatedHandler,
  createPaymentCapturedHandler,
  createPaymentFailedHandler,
  createSubscriptionChangedHandler,
  type BillingDeps,
} from '../application';
import { type Plan } from '../domain/plan';
import { type EntitlementCache } from '../domain/ports';
import {
  InMemoryBillingInvoiceRepository,
  InMemoryBillingStore,
  InMemoryEntitlementService,
  InMemoryPlanLimitReporter,
  InMemoryPlanRepository,
  InMemorySubscriptionRepository,
  InMemoryUsageCounterSource,
} from './in-memory';
import {
  SupabaseBillingInvoiceRepository,
  SupabaseEntitlementService,
  SupabasePlanLimitReporter,
  SupabasePlanRepository,
  SupabaseSubscriptionRepository,
  SupabaseUsageCounterSource,
  asBillingDb,
  type BillingDb,
} from './supabase';

export interface BillingPlansModule {
  readonly deps: BillingDeps;
  readonly entitlements: EntitlementService & EntitlementCache;
  readonly listPlans: ListPlansUseCase;
  readonly getSubscription: GetSubscriptionQuery;
  readonly startSubscription: StartSubscriptionUseCase;
  readonly changePlan: ChangePlanUseCase;
  readonly previewPlanChange: PreviewPlanChangeQuery;
  readonly cancelSubscription: CancelSubscriptionUseCase;
  readonly renewSubscription: RenewSubscriptionUseCase;
  readonly runDueRenewals: RunDueRenewalsUseCase;
  readonly markPastDue: MarkPastDueUseCase;
  readonly recoverFromDunning: RecoverFromDunningUseCase;
  readonly recordPlatformPayment: RecordPlatformPaymentUseCase;
  readonly listBillingInvoices: ListBillingInvoicesQuery;
  readonly getUsageSummary: GetUsageSummaryQuery;
  readonly getUpgradePrompt: GetUpgradePromptQuery;
  readonly adminUpdatePlan: AdminUpdatePlanUseCase;
  readonly adminOverrideSubscription: AdminOverrideSubscriptionUseCase;
  readonly reportLimitReached: ReportLimitReachedUseCase;
  /** Register these with the event dispatcher of the worker. */
  readonly handlers: readonly AnyEventHandler[];
}

export interface BillingModuleOptions {
  readonly clock?: Clock;
}

/** Wires use cases, queries and handlers over any set of adapters. */
export function createBillingPlansModule(
  deps: BillingDeps & { readonly entitlements: EntitlementService & EntitlementCache },
  options: BillingModuleOptions = {},
): BillingPlansModule {
  const clock = options.clock ?? systemClock;
  const startSubscription = new StartSubscriptionUseCase(deps);
  const markPastDue = new MarkPastDueUseCase(deps.subscriptions);
  const recordPlatformPayment = new RecordPlatformPaymentUseCase(deps.invoices);
  return {
    deps,
    entitlements: deps.entitlements,
    listPlans: new ListPlansUseCase(deps.plans),
    getSubscription: new GetSubscriptionQuery(deps),
    startSubscription,
    changePlan: new ChangePlanUseCase(deps),
    previewPlanChange: new PreviewPlanChangeQuery(deps),
    cancelSubscription: new CancelSubscriptionUseCase(deps.subscriptions),
    renewSubscription: new RenewSubscriptionUseCase(deps.subscriptions),
    runDueRenewals: new RunDueRenewalsUseCase(deps.subscriptions),
    markPastDue,
    recoverFromDunning: new RecoverFromDunningUseCase(deps.subscriptions),
    recordPlatformPayment,
    listBillingInvoices: new ListBillingInvoicesQuery(deps.invoices),
    getUsageSummary: new GetUsageSummaryQuery(deps),
    getUpgradePrompt: new GetUpgradePromptQuery(deps),
    adminUpdatePlan: new AdminUpdatePlanUseCase(deps.plans),
    adminOverrideSubscription: new AdminOverrideSubscriptionUseCase(deps),
    reportLimitReached: new ReportLimitReachedUseCase(deps.limitReporter),
    handlers: [
      createOrganizationCreatedHandler({
        subscriptions: deps.subscriptions,
        startSubscription,
        clock,
      }),
      createPaymentCapturedHandler({ recordPlatformPayment, clock }),
      createPaymentFailedHandler({ markPastDue, clock }),
      createSubscriptionChangedHandler({ cache: deps.entitlementCache }),
    ],
  };
}

export interface InMemoryBillingPlansOptions {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly publisher: EventPublisher;
  readonly plans?: readonly Plan[];
}

export interface InMemoryBillingPlans extends BillingPlansModule {
  readonly store: InMemoryBillingStore;
  readonly usage: InMemoryUsageCounterSource;
  readonly entitlements: InMemoryEntitlementService;
  readonly limitReporter: InMemoryPlanLimitReporter;
}

/** The whole module on in-memory adapters, for tests, demos and other modules' tests. */
export function createInMemoryBillingPlans(
  options: InMemoryBillingPlansOptions,
): InMemoryBillingPlans {
  const store = new InMemoryBillingStore(options);
  const usage = new InMemoryUsageCounterSource();
  const entitlements = new InMemoryEntitlementService({ store, usage, clock: options.clock });
  const limitReporter = new InMemoryPlanLimitReporter(options);
  const deps = {
    plans: new InMemoryPlanRepository(store),
    subscriptions: new InMemorySubscriptionRepository(store),
    invoices: new InMemoryBillingInvoiceRepository(store),
    usage,
    entitlements,
    entitlementCache: entitlements,
    limitReporter,
  };
  return {
    ...createBillingPlansModule(deps, { clock: options.clock }),
    store,
    usage,
    entitlements,
    limitReporter,
  };
}

export interface SupabaseBillingPlansOptions extends BillingModuleOptions {
  readonly logger?: Logger;
  readonly entitlementTtlMs?: number;
}

/** The whole module on Supabase adapters; pass the request-scoped client (RLS) or the service client. */
export function createSupabaseBillingPlans(
  client: SupabaseClient | BillingDb,
  options: SupabaseBillingPlansOptions = {},
): BillingPlansModule {
  const db = asBillingDb(client);
  const clock = options.clock ?? systemClock;
  const usage = new SupabaseUsageCounterSource(db);
  const entitlementOptions = {
    clock,
    usage,
    ...(options.entitlementTtlMs === undefined ? {} : { ttlMs: options.entitlementTtlMs }),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  };
  const entitlements = new SupabaseEntitlementService(db, entitlementOptions);
  const deps = {
    plans: new SupabasePlanRepository(db),
    subscriptions: new SupabaseSubscriptionRepository(db),
    invoices: new SupabaseBillingInvoiceRepository(db),
    usage,
    entitlements,
    entitlementCache: entitlements,
    limitReporter: new SupabasePlanLimitReporter(db),
  };
  return createBillingPlansModule(deps, { clock });
}
