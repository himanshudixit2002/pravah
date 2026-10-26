import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  asCatalogClientLike,
  exactlyOne,
  many,
  mapSupabaseError,
  one,
  run,
  type CatalogClient,
  type CatalogClientLike,
} from './client';
import {
  CategoryRemovalRowSchema,
  CategoryRowSchema,
  rowToCategory,
  toCategoryProps,
} from './rows';
import { type Category, type CategoryProps } from '../../domain/category';
import { CatalogErrors } from '../../domain/errors';
import { type CategoryRemoval, type CategoryRepository } from '../../domain/ports';
import { type CategoryId } from '../../domain/types';

export const CATEGORIES_TABLE = 'product_categories';
export const RPC_MOVE_CATEGORY = 'catalog_move_category';
export const RPC_DELETE_CATEGORY = 'catalog_delete_category';

function toRow(category: Category): Record<string, unknown> {
  const c = category.snapshot();
  return {
    id: c.id,
    organization_id: c.organizationId,
    parent_id: c.parentId,
    name: c.name,
    slug: c.slug,
    path: c.path,
    depth: c.depth,
    sort_order: c.sortOrder,
    image_file_id: c.imageFileId,
    platform_category_key: c.platformCategoryKey,
    created_by: c.createdBy,
    updated_by: c.updatedBy,
  };
}

/** Single-row writes go through the table under RLS; subtree moves and deletes are SQL functions. */
export class SupabaseCategoryRepository implements CategoryRepository {
  private readonly client: CatalogClientLike;

  constructor(client: CatalogClient) {
    this.client = asCatalogClientLike(client);
  }

  async insert(category: Category): AsyncResult<Category> {
    const row = await exactlyOne(
      this.client.from(CATEGORIES_TABLE).insert(toRow(category)).select('*').maybeSingle(),
      CategoryRowSchema,
      () => CommonErrors.Unexpected({ reason: 'insert returned no row' }),
    );
    if (!row.ok) return row;
    return ok(rowToCategory(row.value));
  }

  async save(category: Category): AsyncResult<Category> {
    const c = category.snapshot();
    const row = await exactlyOne(
      this.client
        .from(CATEGORIES_TABLE)
        .update({
          name: c.name,
          slug: c.slug,
          sort_order: c.sortOrder,
          image_file_id: c.imageFileId,
          platform_category_key: c.platformCategoryKey,
          updated_by: c.updatedBy,
        })
        .eq('id', c.id)
        .eq('organization_id', c.organizationId)
        .eq('version', c.version)
        .select('*')
        .maybeSingle(),
      CategoryRowSchema,
      () => CommonErrors.Conflict({ id: c.id, expected: c.version }),
    );
    if (!row.ok) return row;
    return ok(rowToCategory(row.value));
  }

  async findById(organizationId: OrganizationId, id: CategoryId): AsyncResult<Category | null> {
    const row = await one(
      this.client
        .from(CATEGORIES_TABLE)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle(),
      CategoryRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : rowToCategory(row.value));
  }

  async listAll(organizationId: OrganizationId): AsyncResult<CategoryProps[]> {
    const rows = await many(
      this.client
        .from(CATEGORIES_TABLE)
        .select('*')
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .order('path'),
      CategoryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toCategoryProps));
  }

  async slugExists(
    organizationId: OrganizationId,
    parentId: CategoryId | null,
    slug: string,
    excludeId?: CategoryId,
  ): AsyncResult<boolean> {
    let query = this.client
      .from(CATEGORIES_TABLE)
      .select('id')
      .eq('organization_id', organizationId)
      .eq('slug', slug)
      .is('deleted_at', null);
    query = parentId === null ? query.is('parent_id', null) : query.eq('parent_id', parentId);
    if (excludeId !== undefined) query = query.neq('id', excludeId);
    const { data, error } = await run(query.limit(1));
    if (error) return err(mapSupabaseError(error));
    return ok(Array.isArray(data) && data.length > 0);
  }

  async move(
    organizationId: OrganizationId,
    id: CategoryId,
    newParentId: CategoryId | null,
  ): AsyncResult<Category> {
    const row = await exactlyOne(
      this.client.rpc(RPC_MOVE_CATEGORY, {
        p_org: organizationId,
        p_id: id,
        p_new_parent: newParentId,
      }),
      CategoryRowSchema,
      () => CatalogErrors.CategoryNotFound({ categoryId: id }),
    );
    if (!row.ok) return row;
    return ok(rowToCategory(row.value));
  }

  async remove(
    organizationId: OrganizationId,
    id: CategoryId,
    reassignTo: CategoryId | null,
  ): AsyncResult<CategoryRemoval> {
    return exactlyOne(
      this.client.rpc(RPC_DELETE_CATEGORY, {
        p_org: organizationId,
        p_id: id,
        p_reassign_to: reassignTo,
      }),
      CategoryRemovalRowSchema,
      () => CatalogErrors.CategoryNotFound({ categoryId: id }),
    );
  }
}
