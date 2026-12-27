import { type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  type Clock,
  type IdGenerator,
  type RandomnessSource,
} from '@pravah/kernel';
import { StorefrontServiceAreaChecker } from '../application/storefront-service-area';
import { type OrdersFulfillmentDeps } from '../application/deps';
import { createOrdersFulfillmentModule, type OrdersFulfillmentModule } from '../application/module';
import { type OtpHasher, type StockReservations } from '../domain/ports';
import { InMemoryOrderRepository } from './in-memory/order-repository';
import { InMemoryReturnRepository } from './in-memory/return-repository';
import { InMemoryOrderSettingsRepository } from './in-memory/settings-repository';
import {
  InMemoryOrderCatalog,
  InMemoryStockAvailability,
  InMemoryStorefrontOrderingSource,
} from './in-memory/sources';
import { RecordingStockReservations } from './in-memory/stock-reservations';
import { InMemoryOrdersStore } from './in-memory/store';
import { MockDeliveryOtpSender } from './mocks/delivery-otp-sender';
import { ManualCourier } from './mocks/manual-courier';
import { MockOrderInvoicing } from './mocks/order-invoicing';
import { MockPaymentRefunds } from './mocks/payment-refunds';
import { WebCryptoOtpHasher } from './otp-hasher';

export interface InMemoryOrdersFulfillmentOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly random?: RandomnessSource | undefined;
  /** Receives every event the repositories publish (tests pass the harness bus). */
  readonly publisher?: EventPublisher | null | undefined;
  /** Defaults to a `RecordingStockReservations`; pass `InventoryStockReservations` for real stock. */
  readonly reservations?: StockReservations | undefined;
  readonly hasher?: OtpHasher | undefined;
}

export interface InMemoryOrdersFulfillment extends OrdersFulfillmentModule {
  readonly deps: OrdersFulfillmentDeps;
  readonly fakes: {
    readonly store: InMemoryOrdersStore;
    readonly orders: InMemoryOrderRepository;
    readonly returns: InMemoryReturnRepository;
    readonly settings: InMemoryOrderSettingsRepository;
    readonly storefronts: InMemoryStorefrontOrderingSource;
    readonly catalog: InMemoryOrderCatalog;
    readonly stock: InMemoryStockAvailability;
    readonly reservations: StockReservations;
    readonly courier: ManualCourier;
    readonly otpSender: MockDeliveryOtpSender;
    readonly invoicing: MockOrderInvoicing;
    readonly refunds: MockPaymentRefunds;
  };
}

/** The whole module on in-memory adapters and mocks: tests, demos and other modules' tests. */
export function createInMemoryOrdersFulfillment(
  options: InMemoryOrdersFulfillmentOptions = {},
): InMemoryOrdersFulfillment {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const store = new InMemoryOrdersStore();
  const reservations = options.reservations ?? new RecordingStockReservations();
  const context = { ids, clock, publisher: options.publisher ?? null, stock: reservations };
  const settings = new InMemoryOrderSettingsRepository(store);
  const storefronts = new InMemoryStorefrontOrderingSource();
  const invoicing = new MockOrderInvoicing(ids);
  const fakes = {
    store,
    orders: new InMemoryOrderRepository(store, context),
    returns: new InMemoryReturnRepository(store, context),
    settings,
    storefronts,
    catalog: new InMemoryOrderCatalog(),
    stock: new InMemoryStockAvailability(),
    reservations,
    courier: new ManualCourier(),
    otpSender: new MockDeliveryOtpSender(),
    invoicing,
    refunds: new MockPaymentRefunds(ids),
  };
  const deps: OrdersFulfillmentDeps = {
    orders: fakes.orders,
    returns: fakes.returns,
    settings,
    storefronts,
    catalog: fakes.catalog,
    stock: fakes.stock,
    serviceAreas: new StorefrontServiceAreaChecker(storefronts, settings),
    courier: fakes.courier,
    otpSender: fakes.otpSender,
    hasher: options.hasher ?? new WebCryptoOtpHasher(),
    invoicing,
    invoiceSources: invoicing,
    refunds: fakes.refunds,
    ids,
    random: options.random ?? new CryptoRandomnessSource(),
    clock,
  };
  return { ...createOrdersFulfillmentModule(deps), deps, fakes };
}
