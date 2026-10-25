import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { CustomerErrors } from '../../domain/errors';
import {
  type CreditNoteFact,
  type CustomerStatsRepository,
  type InvoiceIssuedFact,
  type InvoicePaymentFact,
  type InvoiceRefFact,
} from '../../domain/ports';
import {
  openBalance,
  recordCreditNote,
  recordIssued,
  recordPaid,
  recordPayment,
  recordVoided,
  type CustomerStats,
  type InvoiceBalance,
} from '../../domain/stats';
import { DEFAULT_CURRENCY } from '../../domain/types';
import { type InMemoryCustomersStore } from './store';

/**
 * Keeps one balance row per invoice and re-sums the stats row after every fact, exactly like
 * `customers_record_sales_fact`: whichever fact about an invoice arrives first creates its row (facts
 * may come in any order, ADR-0004), facts about a merged customer land on the survivor, and a fact about
 * a customer the organization does not have is refused.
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
    return this.apply(fact, fact.grandTotal.currency.code, (balance, now) =>
      recordIssued(balance, { grandTotal: fact.grandTotal, issuedAt: fact.issuedAt }, now),
    );
  }

  recordInvoicePayment(fact: InvoicePaymentFact): AsyncResult<CustomerStats> {
    return this.apply(fact, fact.remaining.currency.code, (balance, now) =>
      recordPayment(balance, fact.remaining, now),
    );
  }

  recordInvoicePaid(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.apply(fact, DEFAULT_CURRENCY, (balance, now) => recordPaid(balance, now));
  }

  recordInvoiceVoided(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.apply(fact, DEFAULT_CURRENCY, (balance, now) => recordVoided(balance, now));
  }

  recordCreditNote(fact: CreditNoteFact): AsyncResult<CustomerStats> {
    return this.apply(fact, fact.total.currency.code, (balance, now) =>
      recordCreditNote(balance, fact.creditNoteId, fact.total, now),
    );
  }

  private apply(
    fact: InvoiceRefFact,
    currency: string,
    change: (balance: InvoiceBalance, now: Date) => InvoiceBalance,
  ): AsyncResult<CustomerStats> {
    const now = this.clock.now();
    const customer = this.store.resolveMerged(fact.organizationId, fact.customerId);
    if (customer === null) {
      return Promise.resolve(err(CustomerErrors.NotFound({ customerId: fact.customerId })));
    }
    const existing = this.store.balances.get(fact.invoiceId);
    if (existing !== undefined && existing.organizationId !== fact.organizationId) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ invoiceId: fact.invoiceId, reason: 'another organization' })),
      );
    }
    const balance =
      existing ??
      openBalance(
        {
          organizationId: fact.organizationId,
          invoiceId: fact.invoiceId,
          customerId: customer.id,
          currency,
        },
        now,
      );
    const next = change(balance, now);
    this.store.balances.set(next.invoiceId, next);
    return Promise.resolve(ok(this.store.resumStats(fact.organizationId, next.customerId, now)));
  }
}
