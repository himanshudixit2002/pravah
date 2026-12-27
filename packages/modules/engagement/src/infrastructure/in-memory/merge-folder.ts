import { ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { LoyaltyAccount } from '../../domain/loyalty/account';
import { type PointsLedgerEntry } from '../../domain/loyalty/ledger';
import { type CustomerMergeFolder, type MergeFoldReport } from '../../domain/ports';
import { InMemoryEngagementStore } from './store';

/** In-memory mirror of `engagement_fold_customers` (ADR-0075). */
export class InMemoryCustomerMergeFolder implements CustomerMergeFolder {
  constructor(private readonly store: InMemoryEngagementStore) {}

  foldCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
    now: Date,
  ): AsyncResult<MergeFoldReport> {
    const losers = new Set<string>(loserIds.filter((id) => id !== survivorId));
    for (const id of losers) {
      const customer = this.store.customers.get(id);
      if (customer?.organizationId === organizationId) {
        this.store.customers.set(id, { ...customer, mergedIntoId: survivorId });
      }
    }
    const folded = this.foldAccounts(organizationId, survivorId, [...losers], now);
    let rows = this.repointRows(organizationId, survivorId, losers);
    const referrals = this.repointReferrals(organizationId, survivorId, losers, now);
    rows += referrals.moved;
    return Promise.resolve(
      ok({
        accountsFolded: folded.count,
        ledgerEntries: folded.entries,
        rowsRepointed: rows,
        referralsRejected: referrals.rejected,
        account: folded.account,
      }),
    );
  }

  private foldAccounts(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    losers: readonly string[],
    now: Date,
  ) {
    const key = (id: string) => InMemoryEngagementStore.key(organizationId, id);
    const tiers = this.store.programs.get(organizationId)?.tiers ?? [];
    const loserRows = losers.flatMap((id) => {
      const row = this.store.accounts.get(key(id));
      return row?.mergedIntoCustomerId === null ? [row] : [];
    });
    if (loserRows.length === 0)
      return { count: 0, entries: [] as PointsLedgerEntry[], account: null };
    const survivorRow = this.store.accounts.get(key(survivorId));
    const survivor = survivorRow
      ? LoyaltyAccount.rehydrate(survivorRow)
      : LoyaltyAccount.open(organizationId, survivorId, now);
    const entries: PointsLedgerEntry[] = [];
    for (const row of loserRows) {
      const loser = LoyaltyAccount.rehydrate(row);
      const moved = survivor.absorb(
        loser,
        { out: this.store.ids.next<'LedgerEntryId'>(), in: this.store.ids.next<'LedgerEntryId'>() },
        tiers,
        now,
      );
      if (moved.out) entries.push(moved.out);
      if (moved.in) entries.push(moved.in);
      const s = loser.snapshot();
      this.store.accounts.set(key(s.customerId), { ...s, version: s.version + 1 });
    }
    const s = survivor.snapshot();
    this.store.accounts.set(key(survivorId), {
      ...s,
      lots: survivor.liveLots(),
      version: s.version + 1,
    });
    this.store.ledger.push(...entries);
    return { count: loserRows.length, entries, account: survivor };
  }

  /** Plain references: entries, results, winners, plays, free entries, and codes the survivor lacks. */
  private repointRows(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    losers: ReadonlySet<string>,
  ): number {
    let moved = 0;
    const isLoser = (orgId: string, customerId: string) =>
      orgId === organizationId && losers.has(customerId);
    for (const e of this.store.entries.values()) {
      if (isLoser(e.organizationId, e.customerId)) {
        this.store.entries.set(e.id, { ...e, customerId: survivorId });
        moved += 1;
      }
    }
    for (const [drawId, rows] of this.store.results) {
      const draw = this.store.draws.get(drawId);
      if (draw?.organizationId !== organizationId || !rows.some((r) => losers.has(r.customerId)))
        continue;
      this.store.results.set(
        drawId,
        rows.map((r) => (losers.has(r.customerId) ? { ...r, customerId: survivorId } : r)),
      );
      moved += rows.filter((r) => losers.has(r.customerId)).length;
    }
    for (const w of this.store.winners.values()) {
      if (isLoser(w.organizationId, w.customerId)) {
        this.store.winners.set(w.id, { ...w, customerId: survivorId });
        moved += 1;
      }
    }
    for (const p of this.store.plays.values()) {
      if (isLoser(p.organizationId, p.customerId)) {
        this.store.plays.set(p.id, { ...p, customerId: survivorId });
        moved += 1;
      }
    }
    for (const [index, f] of this.store.freeEntries.entries()) {
      const taken = this.store.freeEntries.some(
        (x) => x.drawId === f.drawId && x.customerId === survivorId,
      );
      if (losers.has(f.customerId) && !taken) {
        this.store.freeEntries[index] = { ...f, customerId: survivorId };
        moved += 1;
      }
    }
    const survivorHasCode = [...this.store.referralCodes.values()].some(
      (c) => c.organizationId === organizationId && c.customerId === survivorId,
    );
    const loserCode = [...this.store.referralCodes.values()].find((c) =>
      isLoser(c.organizationId, c.customerId),
    );
    if (!survivorHasCode && loserCode) {
      this.store.referralCodes.set(loserCode.id, { ...loserCode, customerId: survivorId });
      moved += 1;
    }
    return moved;
  }

  private repointReferrals(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    losers: ReadonlySet<string>,
    now: Date,
  ) {
    let moved = 0;
    let rejected = 0;
    const referred = (id: string) =>
      [...this.store.referrals.values()].some(
        (r) => r.organizationId === organizationId && r.referredCustomerId === id,
      );
    for (const r of this.store.referrals.values()) {
      if (r.organizationId !== organizationId) continue;
      const referrer = losers.has(r.referrerCustomerId) ? survivorId : r.referrerCustomerId;
      const referredId =
        losers.has(r.referredCustomerId) && !referred(survivorId)
          ? survivorId
          : r.referredCustomerId;
      if (referrer === r.referrerCustomerId && referredId === r.referredCustomerId) continue;
      moved += 1;
      const selfReferral =
        referrer === referredId && (r.status === 'pending' || r.status === 'qualified');
      if (selfReferral) rejected += 1;
      this.store.referrals.set(r.id, {
        ...r,
        referrerCustomerId: referrer,
        referredCustomerId: referredId,
        ...(selfReferral
          ? {
              status: 'rejected' as const,
              fraudFlags: [...new Set([...r.fraudFlags, 'self_referral_customer' as const])],
              rejectReason: 'self_referral_after_merge',
              updatedAt: now,
            }
          : {}),
      });
    }
    return { moved, rejected };
  }
}
