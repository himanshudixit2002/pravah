import { CommonErrors, err, ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type CodeJobProps } from '../../domain/code-job';
import { type ImportedSaleProps } from '../../domain/imported-sale';
import {
  type BulkCodeJobRepository,
  type CustomerMergeFolder,
  type HistoricalPurchase,
  type ImportedSalesRepository,
  type InvoiceHistorySource,
  type PurchaseLedger,
  type WriteMeta,
} from '../../domain/ports';
import { comparePurchases, priorFactsOf, type PriorPurchaseFacts, type PurchaseRecord } from '../../domain/purchase';
import { type CodeJobId } from '../../domain/types';
import { type InMemoryRewardsStore } from './store';

export class InMemoryImportedSalesRepository implements ImportedSalesRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  upsert(rows: readonly ImportedSaleProps[], meta: WriteMeta): AsyncResult<{ inserted: number; duplicates: number }> {
    let inserted = 0;
    let duplicates = 0;
    for (const row of rows) {
      const exists = [...this.store.importedSales.values()].some(
        (s) => s.organizationId === row.organizationId && s.fingerprint === row.fingerprint,
      );
      if (exists) {
        duplicates += 1;
        continue;
      }
      this.store.importedSales.set(row.id, { ...row, createdAt: meta.at });
      inserted += 1;
    }
    return Promise.resolve(ok({ inserted, duplicates }));
  }

  findByFingerprint(organizationId: OrganizationId, fingerprint: string): AsyncResult<ImportedSaleProps | null> {
    const sale = [...this.store.importedSales.values()].find((s) => s.organizationId === organizationId && s.fingerprint === fingerprint);
    return Promise.resolve(ok(sale ?? null));
  }
}

export class InMemoryCodeJobRepository implements BulkCodeJobRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  insert(job: CodeJobProps, meta: WriteMeta): AsyncResult<CodeJobProps> {
    const saved = { ...job, createdAt: meta.at, updatedAt: meta.at };
    this.store.codeJobs.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  findById(organizationId: OrganizationId, id: CodeJobId): AsyncResult<CodeJobProps | null> {
    const job = this.store.codeJobs.get(id);
    return Promise.resolve(ok(job?.organizationId === organizationId ? job : null));
  }

  save(job: CodeJobProps, meta: WriteMeta): AsyncResult<CodeJobProps> {
    if (!this.store.codeJobs.has(job.id)) return Promise.resolve(err(CommonErrors.NotFound({ jobId: job.id })));
    const saved = { ...job, updatedAt: meta.at };
    this.store.codeJobs.set(job.id, saved);
    return Promise.resolve(ok(saved));
  }

  listRunnable(limit: number): AsyncResult<readonly CodeJobProps[]> {
    return Promise.resolve(
      ok(
        [...this.store.codeJobs.values()]
          .filter((j) => j.status === 'queued' || j.status === 'running')
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
          .slice(0, limit),
      ),
    );
  }
}

/** The purchase ledger and the simulation history source over the same rows. */
export class InMemoryPurchaseLedger implements PurchaseLedger, InvoiceHistorySource {
  constructor(private readonly store: InMemoryRewardsStore) {}

  record(purchase: PurchaseRecord): AsyncResult<boolean> {
    if (this.store.purchases.has(purchase.invoiceId)) return Promise.resolve(ok(false));
    this.store.purchases.set(purchase.invoiceId, purchase);
    return Promise.resolve(ok(true));
  }

  addPaymentMethod(organizationId: OrganizationId, invoiceId: string, method: string): AsyncResult<void> {
    const p = this.store.purchases.get(invoiceId);
    if (p?.organizationId === organizationId && !p.paymentMethods.includes(method)) {
      this.store.purchases.set(invoiceId, { ...p, paymentMethods: [...p.paymentMethods, method].sort() });
    }
    return Promise.resolve(ok());
  }

  markVoid(organizationId: OrganizationId, invoiceId: string): AsyncResult<void> {
    const p = this.store.purchases.get(invoiceId);
    if (p?.organizationId === organizationId) this.store.purchases.set(invoiceId, { ...p, status: 'void' });
    return Promise.resolve(ok());
  }

  find(organizationId: OrganizationId, invoiceId: string): AsyncResult<PurchaseRecord | null> {
    const p = this.store.purchases.get(invoiceId);
    return Promise.resolve(ok(p?.organizationId === organizationId ? p : null));
  }

  priorFacts(
    organizationId: OrganizationId,
    customerId: CustomerId,
    before: { readonly issuedAt: Date; readonly invoiceId: string },
    currency: string,
  ): AsyncResult<PriorPurchaseFacts> {
    return Promise.resolve(ok(priorFactsOf(this.ofOrganization(organizationId), customerId, before, currency)));
  }

  history(organizationId: OrganizationId, from: Date, to: Date, limit: number): AsyncResult<readonly HistoricalPurchase[]> {
    const all = this.ofOrganization(organizationId);
    const rows = all
      .filter((p) => p.status === 'open' && p.issuedAt.getTime() >= from.getTime() && p.issuedAt.getTime() < to.getTime())
      .sort(comparePurchases)
      .slice(0, limit)
      .map((purchase) => ({
        purchase,
        prior:
          purchase.customerId === null ? null : priorFactsOf(all, purchase.customerId, purchase, purchase.total.currency.code),
      }));
    return Promise.resolve(ok(rows));
  }

  private ofOrganization(organizationId: string): readonly PurchaseRecord[] {
    return [...this.store.purchases.values()].filter((p) => p.organizationId === organizationId);
  }
}

/** ADR-0075 in memory: counters summed into the survivor, every customer reference repointed. */
export class InMemoryCustomerMergeFolder implements CustomerMergeFolder {
  constructor(private readonly store: InMemoryRewardsStore) {}

  fold(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
    _meta: WriteMeta,
  ): AsyncResult<{ countersFolded: number; rowsRepointed: number }> {
    const s = this.store;
    const losers = new Set<string>(loserIds);
    const inOrg = new Set<string>([...s.campaigns.values()].filter((c) => c.organizationId === organizationId).map((c) => c.id));
    let countersFolded = 0;
    for (const [key, count] of [...s.customerCounters.entries()]) {
      const [campaignId = '', customerId = ''] = key.split(':');
      if (!inOrg.has(campaignId) || !losers.has(customerId)) continue;
      const target = `${campaignId}:${survivorId}`;
      s.customerCounters.set(target, (s.customerCounters.get(target) ?? 0) + count);
      s.customerCounters.delete(key);
      countersFolded += 1;
    }
    let rows = 0;
    const move = <T extends { readonly customerId: string | null; readonly organizationId: string }>(row: T): T | null => {
      if (row.organizationId !== organizationId || row.customerId === null || !losers.has(row.customerId)) return null;
      rows += 1;
      return { ...row, customerId: survivorId };
    };
    s.grants.forEach((g, i) => {
      const moved = move(g);
      if (moved) s.grants[i] = moved;
    });
    const repoint = <T extends { readonly customerId: string | null; readonly organizationId: string }>(
      map: Map<string, T>,
    ): void => {
      for (const [id, row] of [...map.entries()]) {
        const moved = move(row);
        if (moved) map.set(id, moved);
      }
    };
    repoint(s.vouchers);
    repoint(s.coupons);
    repoint(s.reservations);
    repoint(s.claims);
    repoint(s.purchases);
    s.couponRedemptions.forEach((u, i) => {
      const moved = move(u);
      if (moved) s.couponRedemptions[i] = moved;
    });
    for (const [key, count] of [...s.velocity.entries()]) {
      const [scope, id, bucket] = key.split(':');
      if (scope !== 'customer' || id === undefined || !losers.has(id)) continue;
      const target = `customer:${survivorId}:${bucket ?? ''}`;
      s.velocity.set(target, (s.velocity.get(target) ?? 0) + count);
      s.velocity.delete(key);
    }
    return Promise.resolve(ok({ countersFolded, rowsRepointed: rows }));
  }
}
