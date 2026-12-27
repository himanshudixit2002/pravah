import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  type Clock,
  type IdGenerator,
  type RandomnessSource,
} from '@pravah/kernel';
import { type OrdersFulfillmentDeps } from '../application/deps';
import { createOrdersFulfillmentModule, type OrdersFulfillmentModule } from '../application/module';
import { StorefrontServiceAreaChecker } from '../application/storefront-service-area';
import {
  type CourierPort,
  type DeliveryOtpSender,
  type OrderInvoicing,
  type OtpHasher,
  type PaymentRefunds,
} from '../domain/ports';
import { ManualCourier } from './mocks/manual-courier';
import { WebCryptoOtpHasher } from './otp-hasher';
import {
  SupabaseInvoiceSourceLookup,
  SupabaseOrderCatalog,
  SupabaseOrderRepository,
  SupabaseOrderSettingsRepository,
  SupabaseReturnRepository,
  SupabaseStockAvailability,
  SupabaseStorefrontOrderingSource,
  asClientLike,
  type OrdersClient,
} from './supabase';

export interface SupabaseOrdersFulfillmentOptions {
  /** The caller's client: a member's or customer's session in the apps (RLS), the service role in workers. */
  readonly client: OrdersClient;
  /**
   * The service-role client, server-side only: storing delivery OTP hashes (a member's session must
   * not choose the code, ADR-0077) and looking up invoice sources for the worker.
   */
  readonly serviceClient: OrdersClient;
  /** Sales: invoices and credit notes per order (an adapter over the sales module, or the mock). */
  readonly invoicing: OrderInvoicing;
  /** Payments: refunds through the gateway (an adapter over the payments module, or the mock). */
  readonly refunds: PaymentRefunds;
  /** Notifications: delivers the delivery OTP to the customer. */
  readonly otpSender: DeliveryOtpSender;
  readonly courier?: CourierPort | undefined;
  readonly hasher?: OtpHasher | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly random?: RandomnessSource | undefined;
  readonly clock?: Clock | undefined;
}

/**
 * Production dependencies over supabase-js clients. The SQL functions append every event in their
 * own transaction (ADR-0051), so no publisher is wired; inventory moves inside those functions.
 */
export function createSupabaseOrdersFulfillmentDeps(
  options: SupabaseOrdersFulfillmentOptions,
): OrdersFulfillmentDeps {
  const client = asClientLike(options.client);
  const service = asClientLike(options.serviceClient);
  const settings = new SupabaseOrderSettingsRepository(client);
  const storefronts = new SupabaseStorefrontOrderingSource(client);
  return {
    orders: new SupabaseOrderRepository(client, service),
    returns: new SupabaseReturnRepository(client),
    settings,
    storefronts,
    catalog: new SupabaseOrderCatalog(client),
    stock: new SupabaseStockAvailability(client),
    serviceAreas: new StorefrontServiceAreaChecker(storefronts, settings),
    courier: options.courier ?? new ManualCourier(),
    otpSender: options.otpSender,
    hasher: options.hasher ?? new WebCryptoOtpHasher(),
    invoicing: options.invoicing,
    invoiceSources: new SupabaseInvoiceSourceLookup(service),
    refunds: options.refunds,
    ids: options.ids ?? new CryptoIdGenerator(),
    random: options.random ?? new CryptoRandomnessSource(),
    clock: options.clock ?? systemClock,
  };
}

/** Supabase adapters plus the module in one call, for app composition roots and the worker. */
export function createSupabaseOrdersFulfillment(options: SupabaseOrdersFulfillmentOptions): {
  readonly deps: OrdersFulfillmentDeps;
  readonly module: OrdersFulfillmentModule;
} {
  const deps = createSupabaseOrdersFulfillmentDeps(options);
  return { deps, module: createOrdersFulfillmentModule(deps) };
}
