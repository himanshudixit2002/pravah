import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type BusinessProfile,
  type BusinessProfileSource,
  type InventoryGateway,
  type ProductCatalog,
  type ProductFacts,
} from '../../domain/ports';
import { type LocationId, type VariantId } from '../../domain/types';
import { call, one, type PurchasingClientLike } from './client';
import { ProductFactsJson, toProductFacts } from './rows-expenses';
import { Uuid } from './rows-common';

/** Catalog facts through `purchasing_product_snapshots` (buyers may lack `product.view`). */
export class SupabaseProductCatalog implements ProductCatalog {
  constructor(private readonly client: PurchasingClientLike) {}

  async snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<readonly ProductFacts[]> {
    if (variantIds.length === 0) return ok([]);
    const rows = await call(
      this.client,
      'purchasing_product_snapshots',
      { p_org: organizationId, p_variant_ids: variantIds },
      ProductFactsJson,
    );
    return rows.ok ? ok(toProductFacts(rows.value)) : rows;
  }
}

const OrganizationRow = z.object({ state_code: z.string().nullable() });
const BranchRow = z.object({ id: Uuid });

/** The organization's GST state and default branch, read under the members' RLS. */
export class SupabaseBusinessProfiles implements BusinessProfileSource {
  constructor(private readonly client: PurchasingClientLike) {}

  async profile(organizationId: OrganizationId): AsyncResult<BusinessProfile> {
    const organization = await one(
      this.client.from('organizations').select('state_code').eq('id', organizationId).maybeSingle(),
      OrganizationRow,
    );
    if (!organization.ok) return organization;
    const branch = await one(
      this.client
        .from('branches')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('is_default', true)
        .is('deleted_at', null)
        .maybeSingle(),
      BranchRow,
    );
    if (!branch.ok) return branch;
    return ok({
      stateCode: organization.value?.state_code?.trim() ?? null,
      defaultLocationId: branch.value === null ? null : (branch.value.id as LocationId),
    });
  }
}

/**
 * In production the SQL functions move stock themselves, inside their own transaction:
 * `purchasing_receive_goods` calls `inventory_receive` and `purchasing_issue_debit_note` calls
 * `inventory_adjust` (ADR-0064, ADR-0066). The repositories never call this gateway's work twice,
 * so the Supabase composition injects this documented no-op.
 */
export const stockMovedBySql: InventoryGateway = {
  receive: () => Promise.resolve(ok()),
  returnToVendor: () => Promise.resolve(ok()),
};
