import { type Id, type OrganizationId, type UserId } from '@pravah/kernel';
import {
  type OrderRepository,
  type OrderSettingsRepository,
  type ReturnRepository,
  type WriteMeta,
} from '../../domain/ports';
import { type OrderDraft } from '../../domain/order-draft';

/**
 * What the order contract suites need from an adapter set: the three repositories over one store
 * (or database) where `organizationId` takes orders, `memberId` is an active team member, and
 * `draft()` builds a valid, priced draft for that organization (unique idempotency keys).
 */
export interface OrdersContractFixture {
  readonly orders: OrderRepository;
  readonly returns: ReturnRepository;
  readonly settings: OrderSettingsRepository;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  readonly memberId: UserId;
  readonly shopperId: UserId;
  readonly otherShopperId: UserId;
  draft(overrides?: Partial<OrderDraft>): OrderDraft;
  meta(): WriteMeta;
  /** Moves the clock (for return windows). */
  advanceDays(days: number): void;
  nextId<B extends string>(): Id<B>;
}
