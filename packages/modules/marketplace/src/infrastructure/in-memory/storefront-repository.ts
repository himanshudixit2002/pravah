import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type PlanFlags } from '../../domain/directory-entry';
import { type PublicStorefront, type StorefrontRepository } from '../../domain/ports';
import { Storefront, defaultStorefrontSettings } from '../../domain/storefront';
import { type InMemoryDirectoryRepository } from './directory-repository';
import { type InMemoryMarketplaceStore } from './store';

/** Storefront rows in memory; a save refreshes the directory row like `marketplace_save_storefront`. */
export class InMemoryStorefrontRepository implements StorefrontRepository {
  constructor(
    private readonly store: InMemoryMarketplaceStore,
    private readonly directory: InMemoryDirectoryRepository,
  ) {}

  find(organizationId: OrganizationId): AsyncResult<Storefront | null> {
    const props = this.store.storefronts.get(organizationId);
    return Promise.resolve(ok(props === undefined ? null : Storefront.rehydrate(props)));
  }

  async save(
    storefront: Storefront,
    expectedVersion: number,
    plan: PlanFlags,
  ): AsyncResult<Storefront> {
    const p = storefront.props;
    const current = this.store.storefronts.get(p.organizationId)?.version ?? 0;
    if (current !== expectedVersion) {
      return err(
        CommonErrors.Conflict({ record: 'storefront', actual: current, expected: expectedVersion }),
      );
    }
    const now = this.store.clock.now();
    const stored = {
      ...p,
      version: current + 1,
      createdAt: current === 0 ? now : p.createdAt,
      updatedAt: now,
    };
    this.store.storefronts.set(p.organizationId, stored);
    const refreshed = await this.directory.refresh(p.organizationId, { plan });
    if (!refreshed.ok) return refreshed;
    return ok(Storefront.rehydrate(stored));
  }

  findPublic(slug: string): AsyncResult<PublicStorefront | null> {
    const entry = [...this.store.directory.values()].find(
      (e) => e.isListed && e.slug === slug.toLowerCase(),
    );
    if (entry === undefined) return Promise.resolve(ok(null));
    const settings =
      this.store.storefronts.get(entry.organizationId) ?? defaultStorefrontSettings();
    return Promise.resolve(
      ok({
        business: entry,
        settings: {
          hero: settings.hero,
          story: settings.story,
          galleryFileIds: settings.galleryFileIds,
          holidays:
            settings.holidays.length > 0
              ? settings.holidays
              : entry.holidays.map((date) => ({ date, label: null })),
          serviceAreas: settings.serviceAreas,
          delivery: settings.delivery,
          seo: settings.seo,
        },
        rating: this.store.businessRating(entry.organizationId),
      }),
    );
  }
}
