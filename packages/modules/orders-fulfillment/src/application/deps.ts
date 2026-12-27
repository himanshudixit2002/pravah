import { type Clock, type IdGenerator, type RandomnessSource } from '@pravah/kernel';
import {
  type CourierPort,
  type DeliveryOtpSender,
  type InvoiceSourceLookup,
  type OrderCatalog,
  type OrderInvoicing,
  type OrderRepository,
  type OrderSettingsRepository,
  type OtpHasher,
  type PaymentRefunds,
  type ReturnRepository,
  type ServiceAreaChecker,
  type StockAvailability,
  type StorefrontOrderingSource,
} from '../domain/ports';

/**
 * Everything the use cases of this context need; each use case declares its subset with `Pick`.
 * There is no publisher: every write is a repository unit of work that appends its own events
 * (SQL functions in production, the injected bus in memory; ADR-0051).
 */
export interface OrdersFulfillmentDeps {
  readonly orders: OrderRepository;
  readonly returns: ReturnRepository;
  readonly settings: OrderSettingsRepository;
  readonly storefronts: StorefrontOrderingSource;
  readonly catalog: OrderCatalog;
  readonly stock: StockAvailability;
  readonly serviceAreas: ServiceAreaChecker;
  readonly courier: CourierPort;
  readonly otpSender: DeliveryOtpSender;
  readonly hasher: OtpHasher;
  readonly invoicing: OrderInvoicing;
  readonly invoiceSources: InvoiceSourceLookup;
  readonly refunds: PaymentRefunds;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  /** Event handlers and jobs have no request context; they read the time here. */
  readonly clock: Clock;
}

/** Permission keys this context checks (seeded by the foundation migration). */
export const PERMISSIONS = {
  view: 'order.view',
  manage: 'order.manage',
  settings: 'organization.manage',
} as const;
