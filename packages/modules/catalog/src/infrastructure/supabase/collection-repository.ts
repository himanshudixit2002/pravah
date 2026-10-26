import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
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
import { COLLECTION_SELECT, CollectionRowSchema, collectionToJson, rowToCollection } from './rows';
import { type Collection } from '../../domain/collection';
import { CatalogErrors } from '../../domain/errors';
import { type CollectionListOptions, type CollectionRepository } from '../../domain/ports';
import { type CollectionId } from '../../domain/types';

export const COLLECTIONS_TABLE = 'product_collections';
export const RPC_SAVE_COLLECTION = 'catalog_save_collection';

/** Collection + items are written together by `catalog_save_collection`; reads embed the items. */
export class SupabaseCollectionRepository implements CollectionRepository {
  private readonly client: CatalogClientLike;

  constructor(client: CatalogClient) {
    this.client = asCatalogClientLike(client);
  }

  insert(collection: Collection): AsyncResult<Collection> {
    return this.persist(collection, null);
  }

  save(collection: Collection): AsyncResult<Collection> {
    return this.persist(collection, collection.version);
  }

  async findById(organizationId: OrganizationId, id: CollectionId): AsyncResult<Collection | null> {
    const row = await one(
      this.client
        .from(COLLECTIONS_TABLE)
        .select(COLLECTION_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle(),
      CollectionRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : rowToCollection(row.value));
  }

  async list(
    organizationId: OrganizationId,
    options: CollectionListOptions = {},
  ): AsyncResult<Collection[]> {
    let query = this.client
      .from(COLLECTIONS_TABLE)
      .select(COLLECTION_SELECT)
      .eq('organization_id', organizationId)
      .is('deleted_at', null);
    if (options.visibleAt !== undefined) {
      const at = options.visibleAt.toISOString();
      query = query
        .or(`visible_from.is.null,visible_from.lte.${at}`)
        .or(`visible_until.is.null,visible_until.gt.${at}`);
    }
    const rows = await many(
      query.order('sort_order').order('name').order('id'),
      CollectionRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(rowToCollection));
  }

  async slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: CollectionId,
  ): AsyncResult<boolean> {
    let query = this.client
      .from(COLLECTIONS_TABLE)
      .select('id')
      .eq('organization_id', organizationId)
      .eq('slug', slug)
      .is('deleted_at', null);
    if (excludeId !== undefined) query = query.neq('id', excludeId);
    const { data, error } = await run(query.limit(1));
    if (error) return err(mapSupabaseError(error));
    return ok(Array.isArray(data) && data.length > 0);
  }

  private async persist(
    collection: Collection,
    expectedVersion: number | null,
  ): AsyncResult<Collection> {
    const row = await exactlyOne(
      this.client.rpc(RPC_SAVE_COLLECTION, {
        p_collection: collectionToJson(collection),
        p_expected_version: expectedVersion,
      }),
      CollectionRowSchema,
      () => CatalogErrors.CollectionNotFound({ collectionId: collection.id }),
    );
    if (!row.ok) return row;
    return ok(rowToCollection(row.value));
  }
}
