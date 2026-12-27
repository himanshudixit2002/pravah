import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type DrawProof } from '../../domain/draw/proof';
import { type FileId, type InvoiceId } from '../../domain/ids';
import {
  type BlocklistLookup,
  type CustomerDirectory,
  type CustomerProfileView,
  type DrawProofPublisher,
  type EngagementRiskSignal,
  type InvoiceEligibility,
  type RiskSignalSink,
} from '../../domain/ports';
import { type InMemoryEngagementStore } from './store';

/** Customers as the store knows them (tests and demos register them with `store.registerCustomer`). */
export class InMemoryCustomerDirectory implements CustomerDirectory {
  constructor(private readonly store: InMemoryEngagementStore) {}

  customerForUser(organizationId: OrganizationId, userId: UserId): AsyncResult<CustomerId | null> {
    const found = this.store
      .customersOfUser(userId)
      .find((c) => c.organizationId === organizationId);
    return Promise.resolve(ok(found?.customerId ?? null));
  }

  profile(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerProfileView | null> {
    const c = this.store.customers.get(this.store.resolveCustomer(organizationId, customerId));
    if (c?.organizationId !== organizationId) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({
        customerId: c.customerId,
        organizationId: c.organizationId,
        displayName: c.displayName,
        phone: c.phone,
        email: c.email,
        userId: c.userId,
        active: c.mergedIntoId === null,
      }),
    );
  }

  visitCount(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number> {
    const c = this.store.customers.get(customerId);
    return Promise.resolve(ok(c?.organizationId === organizationId ? c.visitCount : 0));
  }
}

/** Records the risk signals it receives; tests read `signals`. */
export class InMemoryRiskSignalSink implements RiskSignalSink {
  readonly signals: EngagementRiskSignal[] = [];

  record(signal: EngagementRiskSignal): AsyncResult<void> {
    if (!this.signals.some((s) => s.dedupeKey === signal.dedupeKey)) this.signals.push(signal);
    return Promise.resolve(ok());
  }
}

/** A blocklist held in memory; values are matched case-insensitively. */
export class InMemoryBlocklistLookup implements BlocklistLookup {
  private readonly blocked = new Set<string>();

  block(kind: 'phone' | 'email' | 'device', value: string): void {
    this.blocked.add(`${kind}:${value.trim().toLowerCase()}`);
  }

  isBlocked(kind: 'phone' | 'email' | 'device', value: string): AsyncResult<boolean> {
    return Promise.resolve(ok(this.blocked.has(`${kind}:${value.trim().toLowerCase()}`)));
  }
}

/** Invoices tests declare voided, as sales would report them at draw time. */
export class InMemoryInvoiceEligibility implements InvoiceEligibility {
  private readonly voided = new Set<string>();

  markVoided(invoiceId: string): void {
    this.voided.add(invoiceId);
  }

  voidedAmong(
    _organizationId: OrganizationId,
    invoiceIds: readonly InvoiceId[],
  ): AsyncResult<ReadonlySet<InvoiceId>> {
    return Promise.resolve(ok(new Set(invoiceIds.filter((id) => this.voided.has(id)))));
  }
}

/**
 * The production default until sales exposes an invoice-status lookup: the `InvoiceVoided` handler has
 * already marked those entries ineligible, and the draw start treats ineligible entries as excluded,
 * so no extra lookup is needed for voids whose events were processed before the draw started.
 */
export class EventDrivenInvoiceEligibility implements InvoiceEligibility {
  voidedAmong(): AsyncResult<ReadonlySet<InvoiceId>> {
    return Promise.resolve(ok(new Set<InvoiceId>()));
  }
}

/** Keeps every published proof (the downloadable copy); returns no file id. */
export class InMemoryDrawProofPublisher implements DrawProofPublisher {
  readonly published: { readonly organizationId: OrganizationId; readonly proof: DrawProof }[] = [];

  publish(organizationId: OrganizationId, proof: DrawProof): AsyncResult<FileId | null> {
    this.published.push({ organizationId, proof });
    return Promise.resolve(ok(null));
  }
}
