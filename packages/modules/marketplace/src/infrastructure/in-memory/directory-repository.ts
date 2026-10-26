import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  buildDirectoryEntry,
  NO_PLAN_FLAGS,
  type DirectoryEntry,
} from '../../domain/directory-entry';
import {
  type BusinessProfileSource,
  type DirectoryRepository,
  type RefreshOptions,
} from '../../domain/ports';
import { businessDocument } from '../../domain/search-document';
import { documentKey, type InMemoryMarketplaceStore } from './store';

/**
 * Worker writes of the directory, mirroring `marketplace_refresh_business`: the row is rebuilt from
 * the profile, the storefront and the derived tables, the business's search document is rewritten
 * and every document of the business takes its location.
 */
export class InMemoryDirectoryRepository implements DirectoryRepository {
  constructor(
    private readonly store: InMemoryMarketplaceStore,
    private readonly profiles: BusinessProfileSource,
  ) {}

  async refresh(
    organizationId: OrganizationId,
    options: RefreshOptions = {},
  ): AsyncResult<DirectoryEntry | null> {
    const profile = await this.profiles.get(organizationId);
    if (!profile.ok) return profile;
    if (profile.value === null) {
      this.store.directory.delete(organizationId);
      this.store.documents.delete(documentKey('business', organizationId));
      return ok(null);
    }
    if (options.plan) this.store.plans.set(organizationId, options.plan);
    const previous = this.store.directory.get(organizationId) ?? null;
    const storefront = this.store.storefronts.get(organizationId) ?? null;
    const now = this.store.clock.now();
    const entry = buildDirectoryEntry({
      profile: profile.value,
      storefront,
      rating: this.store.businessRating(organizationId),
      followerCount: this.store.followerCount(organizationId),
      hasLiveOffers: this.store.hasActiveOffers(organizationId),
      isFeatured: this.store.featured.has(organizationId),
      plan: this.store.plans.get(organizationId) ?? NO_PLAN_FLAGS,
      alreadyVerified: (previous?.isVerified ?? false) || options.verified === true,
      now,
    });
    this.store.directory.set(organizationId, entry);
    const story = storefront?.story ?? profile.value.story;
    this.store.documents.set(
      documentKey('business', organizationId),
      businessDocument(entry, story, now),
    );
    for (const [key, doc] of this.store.documents) {
      if (doc.organizationId === organizationId)
        this.store.documents.set(key, { ...doc, location: entry.location });
    }
    return ok(entry);
  }

  /** Rows whose profile changed after their last refresh (SQL: organization and branch stamps). */
  async refreshStale(limit: number): AsyncResult<number> {
    let refreshed = 0;
    for (const entry of [...this.store.directory.values()]) {
      if (refreshed >= limit) break;
      const profile = await this.profiles.get(entry.organizationId);
      if (!profile.ok) return profile;
      if (
        profile.value !== null &&
        profile.value.updatedAt.getTime() <= entry.refreshedAt.getTime()
      )
        continue;
      const result = await this.refresh(entry.organizationId);
      if (!result.ok) return result;
      refreshed += 1;
    }
    return ok(refreshed);
  }

  setFeatured(
    organizationId: OrganizationId,
    featured: boolean,
  ): AsyncResult<DirectoryEntry | null> {
    if (!this.store.directory.has(organizationId)) return Promise.resolve(ok(null));
    if (featured) this.store.featured.add(organizationId);
    else this.store.featured.delete(organizationId);
    this.store.patchEntry(organizationId, { isFeatured: featured });
    return Promise.resolve(ok(this.store.directory.get(organizationId) ?? null));
  }

  findById(organizationId: OrganizationId): AsyncResult<DirectoryEntry | null> {
    return Promise.resolve(ok(this.store.directory.get(organizationId) ?? null));
  }
}
