import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type PlanFlags } from '../../domain/directory-entry';
import { type PublicStorefront, type StorefrontRepository } from '../../domain/ports';
import { Storefront } from '../../domain/storefront';
import {
  FUNCTIONS,
  RowShapeInvalid,
  TABLES,
  asMarketplaceClientLike,
  one,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import {
  STOREFRONT_COLUMNS,
  StorefrontPublicRowSchema,
  StorefrontRowSchema,
  storefrontSettingsJson,
  toPublicStorefront,
  toStorefrontProps,
} from './rows-directory';

/** Storefront rows under RLS; saves go through `marketplace_save_storefront` (version + rebuild). */
export class SupabaseStorefrontRepository implements StorefrontRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async find(organizationId: OrganizationId): AsyncResult<Storefront | null> {
    const row = await one(
      this.db
        .from(TABLES.storefronts)
        .select(STOREFRONT_COLUMNS)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      StorefrontRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Storefront.rehydrate(toStorefrontProps(row.value)));
  }

  async save(
    storefront: Storefront,
    expectedVersion: number,
    plan: PlanFlags,
  ): AsyncResult<Storefront> {
    const row = await one(
      this.db.rpc(FUNCTIONS.saveStorefront, {
        p_org: storefront.props.organizationId,
        p_settings: storefrontSettingsJson(storefront.props),
        p_expected_version: expectedVersion,
        p_plan: { priority: plan.priority, customTheme: plan.customTheme },
      }),
      StorefrontRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(RowShapeInvalid({ reason: `${FUNCTIONS.saveStorefront} returned no row` }));
    return ok(Storefront.rehydrate(toStorefrontProps(row.value)));
  }

  async findPublic(slug: string): AsyncResult<PublicStorefront | null> {
    const row = await one(
      this.db.rpc(FUNCTIONS.storefrontPublic, { p_slug: slug }),
      StorefrontPublicRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toPublicStorefront(row.value));
  }
}
