import {
  ok,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import {
  type CreditNoteFact,
  type CustomerStatsRepository,
  type InvoiceIssuedFact,
  type InvoicePaymentFact,
  type InvoiceRefFact,
} from '../../domain/ports';
import {
  emptyStats,
  recordCreditNote,
  recordIssued,
  recordPaid,
  recordPayment,
  recordVoided,
  type CustomerStats,
  type InvoiceBalance,
} from '../../domain/stats';
import { type InMemoryCustomersStore } from './store';

/**
 * Keeps one balance row per invoice and re-sums the stats row after every fact, exactly like
 * `customers_record_sales_fact`. Facts about an invoice nobody recorded as issued are ignored (the
 * issue event will re-sum when it arrives), and facts about a merged customer land on the survivor.
 */
export class InMemoryCustomerStatsRepository implements CustomerStatsRepository {
  constructor(
    private readonly store: InMemoryCustomersStore,
    private readonly clock: Clock,
  ) {}

  get(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerStats | null> {
    const stats = this.store.statsOf(customerId);
    return Promise.resolve(
      ok(stats !== null && stats.organizationId === organizationId ? stats : null),
    );
  }

  getMany(
    organizationId: OrganizationId,
    customerIds: readonly CustomerId[],
  ): AsyncResult<CustomerStats[]> {
    const out: CustomerStats[] = [];
    for (const id of new Set(customerIds)) {
      const stats = this.store.statsOf(id);
      if (stats !== null && stats.organizationId === organizationId) out.push(stats);
    }
    return Promise.resolve(ok(out));
  }

  recordInvoiceIssued(fact: InvoiceIssuedFact): AsyncResult<CustomerStats> {
    const now = this.clock.now();
    const customerId = this.resolve(fact.organizationId, fact.customerId);
    const existing = this.store.balances.get(fact.invoiceId) ?? null;
    const balance = recordIssued(existing, { ...fact, customerId }, now);
    return this.commit(fact.organizationId, balance, now);
  }

  recordInvoicePayment(fact: InvoicePaymentFact): AsyncResult<CustomerStats> {
    return this.apply(fact, (balance, now) => recordPayment(balance, fact.remaining, now));
  }

  recordInvoicePaid(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.apply(fact, (balance, now) => recordPaid(balance, now));
  }

  recordInvoiceVoided(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.apply(fact, (balance, now) => recordVoided(balance, now));
  }

  recordCreditNote(fact: CreditNoteFact): AsyncResult<CustomerStats> {
    return this.apply(fact, (balance, now) =>
      recordCreditNote(balance, fact.creditNoteId, fact.total, now),
    );
  }

  private apply(
    fact: InvoiceRefFact,
    change: (balance: InvoiceBalance, now: Date) => InvoiceBalance,
  ): AsyncResult<CustomerStats> {
    const now = this.clock.now();
    const balance = this.store.balances.get(fact.invoiceId);
    if (balance?.organizationId !== fact.organizationId) {
      const customerId = this.resolve(fact.organizationId, fact.customerId);
      return Promise.resolve(
        ok(this.store.statsOf(customerId) ?? emptyStats(fact.organizationId, customerId, now)),
      );
    }
    return this.commit(fact.organizationId, change(balance, now), now);
  }

  private commit(
    organizationId: OrganizationId,
    balance: InvoiceBalance,
    now: Date,
  ): AsyncResult<CustomerStats> {
    this.store.balances.set(balance.invoiceId, balance);
    return Promise.resolve(ok(this.store.resumStats(organizationId, balance.customerId, now)));
  }

  private resolve(organizationId: OrganizationId, customerId: CustomerId): CustomerId {
    return this.store.resolveMerged(organizationId, customerId)?.id ?? customerId;
  }
}
