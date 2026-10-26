import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { LAUNCH_CATEGORIES, type CategoryNode } from '../../domain/category-taxonomy';
import { type BusinessProfile } from '../../domain/directory-entry';
import {
  type BusinessProfileSource,
  type CategoryTaxonomy,
  type CustomerNameLookup,
  type ExpiringVoucher,
  type PublicFileUrls,
  type PublishedProductSource,
  type TargetedAudienceSource,
  type UpcomingDraw,
  type UpcomingDrawsPort,
  type WalletSummaryPort,
} from '../../domain/ports';
import { type PublishedProductSnapshot } from '../../domain/public-product';
import { type AudienceCandidate } from '../../domain/targeted-message';
import { type ProductId, type SegmentId } from '../../domain/types';

/** organizations' profiles held in memory; `put` replaces one (tests and demos). */
export class InMemoryBusinessProfileSource implements BusinessProfileSource {
  private readonly profiles = new Map<string, BusinessProfile>();

  put(profile: BusinessProfile): void {
    this.profiles.set(profile.organizationId, profile);
  }

  remove(organizationId: OrganizationId): void {
    this.profiles.delete(organizationId);
  }

  get(organizationId: OrganizationId): AsyncResult<BusinessProfile | null> {
    return Promise.resolve(ok(this.profiles.get(organizationId) ?? null));
  }
}

/** catalog facts held in memory. */
export class InMemoryPublishedProductSource implements PublishedProductSource {
  private readonly products = new Map<string, PublishedProductSnapshot>();

  put(snapshot: PublishedProductSnapshot): void {
    this.products.set(`${snapshot.organizationId}:${snapshot.productId}`, snapshot);
  }

  remove(organizationId: OrganizationId, productId: ProductId): void {
    this.products.delete(`${organizationId}:${productId}`);
  }

  get(
    organizationId: OrganizationId,
    productId: ProductId,
  ): AsyncResult<PublishedProductSnapshot | null> {
    return Promise.resolve(ok(this.products.get(`${organizationId}:${productId}`) ?? null));
  }
}

export class InMemoryCustomerNameLookup implements CustomerNameLookup {
  private readonly names = new Map<string, string>();

  set(organizationId: OrganizationId, customerId: CustomerId, name: string): void {
    this.names.set(`${organizationId}:${customerId}`, name);
  }

  displayName(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<string | null> {
    return Promise.resolve(ok(this.names.get(`${organizationId}:${customerId}`) ?? null));
  }
}

/** Segment members with consent facts, as the customers module would answer. */
export class InMemoryTargetedAudienceSource implements TargetedAudienceSource {
  private readonly segments = new Map<string, AudienceCandidate[]>();

  set(
    organizationId: OrganizationId,
    segmentId: SegmentId,
    candidates: readonly AudienceCandidate[],
  ): void {
    this.segments.set(`${organizationId}:${segmentId}`, [...candidates]);
  }

  candidates(
    organizationId: OrganizationId,
    segmentId: SegmentId,
  ): AsyncResult<AudienceCandidate[] | null> {
    const found = this.segments.get(`${organizationId}:${segmentId}`);
    return Promise.resolve(ok(found === undefined ? null : [...found]));
  }
}

/**
 * Public file URLs under a base URL. Files registered as private resolve to nothing, the way the
 * files module never hands out a public URL for a private object.
 */
export class InMemoryPublicFileUrls implements PublicFileUrls {
  private readonly privateIds = new Set<string>();

  constructor(private readonly baseUrl = 'https://files.pravah.test/public') {}

  markPrivate(fileId: string): void {
    this.privateIds.add(fileId);
  }

  resolve(fileIds: readonly string[]): AsyncResult<ReadonlyMap<string, string>> {
    const out = new Map<string, string>();
    for (const id of fileIds) if (!this.privateIds.has(id)) out.set(id, `${this.baseUrl}/${id}`);
    return Promise.resolve(ok(out));
  }
}

/** The ADR-0001 launch taxonomy; platform-admin's editable taxonomy plugs in behind the same port. */
export class StaticCategoryTaxonomy implements CategoryTaxonomy {
  constructor(private readonly nodes: readonly CategoryNode[] = LAUNCH_CATEGORIES) {}

  list(): AsyncResult<readonly CategoryNode[]> {
    return Promise.resolve(ok(this.nodes));
  }
}

/** rewards' wallet summary in memory (the composition root wires rewards' adapter when it exists). */
export class InMemoryWalletSummary implements WalletSummaryPort {
  private readonly vouchers = new Map<UserId, ExpiringVoucher[]>();

  set(userId: UserId, vouchers: readonly ExpiringVoucher[]): void {
    this.vouchers.set(userId, [...vouchers]);
  }

  expiringVouchers(userId: UserId, now: Date, limit: number): AsyncResult<ExpiringVoucher[]> {
    const live = (this.vouchers.get(userId) ?? [])
      .filter((v) => v.expiresAt.getTime() > now.getTime())
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
    return Promise.resolve(ok(live.slice(0, limit)));
  }
}

/** engagement's upcoming draws in memory. */
export class InMemoryUpcomingDraws implements UpcomingDrawsPort {
  private readonly draws = new Map<UserId, UpcomingDraw[]>();

  set(userId: UserId, draws: readonly UpcomingDraw[]): void {
    this.draws.set(userId, [...draws]);
  }

  upcomingDraws(userId: UserId, now: Date, limit: number): AsyncResult<UpcomingDraw[]> {
    const upcoming = (this.draws.get(userId) ?? [])
      .filter((d) => d.scheduledAt.getTime() > now.getTime())
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
    return Promise.resolve(ok(upcoming.slice(0, limit)));
  }
}
