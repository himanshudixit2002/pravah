import {
  type BranchId,
  type Clock,
  type CustomerId,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type EventPublisher } from '@pravah/events';
import { type StoredOtp } from '../../domain/delivery-otp';
import { type OrderProps } from '../../domain/order';
import { type StockReservations } from '../../domain/ports';
import { type ReturnRequestProps } from '../../domain/return-request';
import { type OrderSettings } from '../../domain/settings';
import { type HistoryEntry } from '../../domain/timeline';
import { type OrderId } from '../../domain/types';

/** What the in-memory store knows about a tenant (stands in for organizations, branches, members). */
export interface OrganizationRef {
  readonly name: string;
  readonly slug: string;
  readonly timezone: string;
  readonly fiscalYearStartMonth: number;
  readonly defaultBranchId: BranchId | null;
  readonly branchIds: ReadonlySet<string>;
  /** Active team members (assignees must be one of them, as `orders_transition` checks). */
  readonly memberIds: ReadonlySet<string>;
}

/** Shared services the in-memory repositories use. */
export interface InMemoryContext {
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly publisher: EventPublisher | null;
  /** The inventory side effects of `orders_transition`; `null` skips them. */
  readonly stock: StockReservations | null;
}

/**
 * One shared store for the in-memory repositories, mirroring the tables, so the adapters can
 * reproduce the cross-table effects of the SQL functions (history rows, OTP hashes, numbering,
 * customer-by-user rows, idempotency keys).
 */
export class InMemoryOrdersStore {
  readonly orders = new Map<string, OrderProps>();
  readonly history = new Map<string, HistoryEntry[]>();
  /** Delivery OTP hashes, never part of the aggregate (the column is unreadable in SQL too). */
  readonly otps = new Map<string, StoredOtp>();
  readonly returns = new Map<string, ReturnRequestProps>();
  readonly settings = new Map<string, OrderSettings>();
  /** `${organizationId}:${userId}` → the user's own customer row in that organization. */
  readonly customers = new Map<string, CustomerId>();
  /** `${userId}:${idempotencyKey}` → the order that key placed. */
  readonly idempotency = new Map<string, OrderId>();
  /** `${organizationId}:${fiscalYear}` → last number used. */
  readonly sequences = new Map<string, number>();
  /** `${orderId}:${refundId}` already counted. */
  readonly refunds = new Set<string>();
  readonly organizations = new Map<string, OrganizationRef>();

  /** Test and demo helper: registers a tenant with its default branch and team. */
  registerOrganization(
    id: OrganizationId,
    ref: Partial<OrganizationRef> & { readonly name: string; readonly slug: string },
  ): void {
    this.organizations.set(id, {
      timezone: 'Asia/Kolkata',
      fiscalYearStartMonth: 4,
      defaultBranchId: null,
      branchIds: new Set(
        ref.defaultBranchId === undefined || ref.defaultBranchId === null
          ? []
          : [ref.defaultBranchId],
      ),
      memberIds: new Set(),
      ...ref,
    });
  }

  registerMember(organizationId: OrganizationId, userId: UserId): void {
    const org = this.organizations.get(organizationId);
    if (org === undefined) throw new Error(`register organization ${organizationId} first`);
    this.organizations.set(organizationId, {
      ...org,
      memberIds: new Set([...org.memberIds, userId]),
    });
  }

  registerBranch(organizationId: OrganizationId, branchId: BranchId): void {
    const org = this.organizations.get(organizationId);
    if (org === undefined) throw new Error(`register organization ${organizationId} first`);
    this.organizations.set(organizationId, {
      ...org,
      branchIds: new Set([...org.branchIds, branchId]),
    });
  }

  historyOf(orderId: string): HistoryEntry[] {
    return this.history.get(orderId) ?? [];
  }

  appendHistory(entry: HistoryEntry): void {
    this.history.set(entry.orderId, [...this.historyOf(entry.orderId), entry]);
  }
}
