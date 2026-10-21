import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type InMemoryCatalogDatabase } from './database';
import { Collection, type CollectionProps } from '../../domain/collection';
import { CatalogErrors } from '../../domain/errors';
import { type CollectionListOptions, type CollectionRepository } from '../../domain/ports';
import { type CollectionId } from '../../domain/types';

export class InMemoryCollectionRepository implements CollectionRepository {
  constructor(private readonly db: InMemoryCatalogDatabase) {}

  insert(collection: Collection): AsyncResult<Collection> {
    const props = collection.snapshot();
    if (this.db.collections.has(props.id))
      return Promise.resolve(err(CommonErrors.Conflict({ id: props.id })));
    if (this.slugTaken(props))
      return Promise.resolve(err(CatalogErrors.SlugTaken({ slug: props.slug })));
    this.db.collections.set(props.id, props);
    return Promise.resolve(ok(Collection.rehydrate(props)));
  }

  save(collection: Collection): AsyncResult<Collection> {
    const props = collection.snapshot();
    const existing = this.db.collections.get(props.id);
    if (existing?.organizationId !== props.organizationId) {
      return Promise.resolve(err(CatalogErrors.CollectionNotFound({ collectionId: props.id })));
    }
    if (existing.version !== props.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            id: props.id,
            expected: props.version,
            actual: existing.version,
          }),
        ),
      );
    }
    if (this.slugTaken(props))
      return Promise.resolve(err(CatalogErrors.SlugTaken({ slug: props.slug })));
    const stored: CollectionProps = { ...props, version: existing.version + 1 };
    this.db.collections.set(props.id, stored);
    return Promise.resolve(ok(Collection.rehydrate(stored)));
  }

  findById(organizationId: OrganizationId, id: CollectionId): AsyncResult<Collection | null> {
    const props = this.db.collections.get(id);
    const live = props?.organizationId === organizationId && props.deletedAt === null;
    return Promise.resolve(ok(live ? Collection.rehydrate(props) : null));
  }

  list(
    organizationId: OrganizationId,
    options: CollectionListOptions = {},
  ): AsyncResult<Collection[]> {
    const at = options.visibleAt;
    const rows = this.db
      .collectionsOf(organizationId)
      .map((c) => Collection.rehydrate(c))
      .filter((c) => at === undefined || c.isVisibleAt(at))
      .sort((a, b) => {
        const sa = a.snapshot();
        const sb = b.snapshot();
        return (
          sa.sortOrder - sb.sortOrder || sa.name.localeCompare(sb.name) || (sa.id < sb.id ? -1 : 1)
        );
      });
    return Promise.resolve(ok(rows));
  }

  slugExists(
    organizationId: OrganizationId,
    slug: string,
    excludeId?: CollectionId,
  ): AsyncResult<boolean> {
    return Promise.resolve(
      ok(this.db.collectionsOf(organizationId).some((c) => c.slug === slug && c.id !== excludeId)),
    );
  }

  private slugTaken(
    props: Pick<CollectionProps, 'id' | 'organizationId' | 'slug' | 'deletedAt'>,
  ): boolean {
    return (
      props.deletedAt === null &&
      this.db
        .collectionsOf(props.organizationId)
        .some((c) => c.id !== props.id && c.slug === props.slug)
    );
  }
}
