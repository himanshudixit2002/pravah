import {
  CommonErrors,
  asId,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import {
  LIVE_CLAIM_STATUSES,
  claimApprovedEvent,
  claimSubmittedEvent,
  decideClaim,
  type ClaimProps,
} from '../../domain/claim';
import { RewardsErrors } from '../../domain/errors';
import { type ClaimDecisionInput, type ClaimRepository, type WriteMeta } from '../../domain/ports';
import { REVIEW_THRESHOLD, type ClaimId, type ImportedSaleId } from '../../domain/types';
import { DAY_BUCKETS, claimVelocityKeys, limitFor, type VelocityLimits } from '../../domain/velocity';
import { type InMemoryRewardsStore } from './store';
import { countWindow, hitBucket } from './velocity-counter';

interface QueueCursor {
  readonly r: number;
  readonly s: string;
  readonly i: string;
}

interface UserCursor {
  readonly s: string;
  readonly i: string;
}

const sameCampaign = (a: string | null, b: string | null) => a === b;

/** In-memory mirror of `rewards_submit_claim` and `rewards_decide_claim`. */
export class InMemoryClaimRepository implements ClaimRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  async submit(claim: ClaimProps, limits: VelocityLimits, meta: WriteMeta): AsyncResult<ClaimProps> {
    const s = this.store;
    const duplicate = [...s.claims.values()].some(
      (c) =>
        c.organizationId === claim.organizationId &&
        c.fingerprint === claim.fingerprint &&
        sameCampaign(c.campaignId, claim.campaignId) &&
        LIVE_CLAIM_STATUSES.includes(c.status),
    );
    if (duplicate) return err(RewardsErrors.ClaimDuplicate({ fingerprint: claim.fingerprint }));
    const keys = claimVelocityKeys(claim.customerId, claim.deviceId, claim.ip);
    for (const key of keys) {
      if (countWindow(s, key.scope, key.key, meta.at, DAY_BUCKETS) >= limitFor(key.scope, limits)) {
        return err(RewardsErrors.ClaimVelocityExceeded({ scope: key.scope }));
      }
    }
    for (const key of keys) hitBucket(s, key.scope, key.key, meta.at);
    s.claims.set(claim.id, claim);
    if (claim.status === 'auto_matched' && claim.importedSaleId !== null) this.matchSale(claim.importedSaleId, claim.id);
    await s.emit(
      [claimSubmittedEvent(claim), claim.status === 'auto_matched' ? claimApprovedEvent(claim) : null],
      meta,
      claim.organizationId,
    );
    return ok(claim);
  }

  async decide(
    organizationId: OrganizationId,
    claimId: ClaimId,
    decision: ClaimDecisionInput,
    expectedVersion: number | null,
    meta: WriteMeta,
  ): AsyncResult<ClaimProps> {
    const s = this.store;
    const claim = s.claims.get(claimId);
    if (claim?.organizationId !== organizationId) return err(RewardsErrors.ClaimNotFound({ claimId }));
    if (expectedVersion !== null && claim.version !== expectedVersion) {
      return err(CommonErrors.Conflict({ record: 'claim', actual: claim.version, expected: expectedVersion }));
    }
    const decided = decideClaim(claim, decision, meta.actorId, meta.at);
    if (!decided.ok) return decided;
    if (decided.value.claim.status !== 'rejected') {
      const approvedTwin = [...s.claims.values()].some(
        (c) =>
          c.id !== claim.id &&
          c.organizationId === organizationId &&
          c.fingerprint === claim.fingerprint &&
          sameCampaign(c.campaignId, claim.campaignId) &&
          (c.status === 'approved' || c.status === 'auto_matched'),
      );
      if (approvedTwin) return err(RewardsErrors.ClaimDuplicate({ fingerprint: claim.fingerprint }));
    }
    if (decision.decision === 'auto_match' && decision.importedSaleId !== null) {
      const sale = s.importedSales.get(decision.importedSaleId);
      if (sale?.matchedClaimId !== null && sale?.matchedClaimId !== undefined) {
        return err(RewardsErrors.ClaimDuplicate({ importedSaleId: decision.importedSaleId }));
      }
      this.matchSale(decision.importedSaleId, claim.id);
    }
    s.claims.set(claim.id, decided.value.claim);
    await s.emit(decided.value.events, meta, organizationId);
    return ok(decided.value.claim);
  }

  findById(organizationId: OrganizationId | null, id: ClaimId): AsyncResult<ClaimProps | null> {
    const claim = this.store.claims.get(id);
    return Promise.resolve(ok(claim && (organizationId === null || claim.organizationId === organizationId) ? claim : null));
  }

  fingerprintSeenElsewhere(organizationId: OrganizationId, fingerprint: string, customerId: CustomerId): AsyncResult<boolean> {
    return Promise.resolve(
      ok(
        [...this.store.claims.values()].some(
          (c) => c.organizationId === organizationId && c.fingerprint === fingerprint && c.customerId !== customerId,
        ),
      ),
    );
  }

  listQueue(organizationId: OrganizationId, page: PageRequest): AsyncResult<Page<ClaimProps>> {
    const cursor = page.cursor ? decodeCursor<QueueCursor>(page.cursor) : null;
    const order = (a: ClaimProps, b: ClaimProps) =>
      b.riskScore - a.riskScore || a.submittedAt.getTime() - b.submittedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const rows = [...this.store.claims.values()]
      .filter((c) => c.organizationId === organizationId && (c.status === 'under_review' || c.status === 'submitted'))
      .sort(order)
      .filter((c) => {
        if (cursor === null) return true;
        const pivot = { ...c, riskScore: cursor.r, submittedAt: new Date(cursor.s), id: asId<'ClaimId'>(cursor.i) };
        return order(c, pivot) > 0;
      })
      .slice(0, page.limit + 1);
    return Promise.resolve(
      ok(pageFromRows(rows, page.limit, (c) => encodeCursor({ r: c.riskScore, s: c.submittedAt.toISOString(), i: c.id }))),
    );
  }

  listForUser(userId: UserId, page: PageRequest): AsyncResult<Page<ClaimProps>> {
    const cursor = page.cursor ? decodeCursor<UserCursor>(page.cursor) : null;
    const rows = [...this.store.claims.values()]
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime() || (a.id < b.id ? 1 : -1))
      .filter((c) => {
        if (cursor === null) return true;
        const t = new Date(cursor.s).getTime();
        return c.submittedAt.getTime() < t || (c.submittedAt.getTime() === t && c.id < cursor.i);
      })
      .slice(0, page.limit + 1);
    return Promise.resolve(ok(pageFromRows(rows, page.limit, (c) => encodeCursor({ s: c.submittedAt.toISOString(), i: c.id }))));
  }

  matchableAgainstImports(
    organizationId: OrganizationId,
  ): AsyncResult<readonly { readonly claim: ClaimProps; readonly importedSaleId: ImportedSaleId }[]> {
    const sales = [...this.store.importedSales.values()].filter(
      (sale) => sale.organizationId === organizationId && sale.matchedClaimId === null,
    );
    const out: { claim: ClaimProps; importedSaleId: ImportedSaleId }[] = [];
    const used = new Set<string>();
    const pending = [...this.store.claims.values()]
      .filter(
        (c) =>
          c.organizationId === organizationId &&
          c.method === 'external_upload' &&
          c.status === 'under_review' &&
          c.riskScore < REVIEW_THRESHOLD,
      )
      .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime() || (a.id < b.id ? -1 : 1));
    for (const claim of pending) {
      const sale = sales.find((x) => x.fingerprint === claim.fingerprint && !used.has(x.id));
      if (!sale) continue;
      used.add(sale.id);
      out.push({ claim, importedSaleId: sale.id });
    }
    return Promise.resolve(ok(out));
  }

  private matchSale(importedSaleId: ImportedSaleId, claimId: ClaimId): void {
    const sale = this.store.importedSales.get(importedSaleId);
    if (sale) this.store.importedSales.set(sale.id, { ...sale, matchedClaimId: claimId });
  }
}
