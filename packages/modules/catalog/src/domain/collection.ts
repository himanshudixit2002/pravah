import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { slugify, validateSlug } from './slug';
import { CATALOG_LIMITS, type CollectionId, type FileId, type ProductId } from './types';

export const COLLECTION_NAME_MAX_LENGTH = 120;
export const COLLECTION_DESCRIPTION_MAX_LENGTH = 2000;

/**
 * A curated, ordered set of products ("New arrivals", "Festive specials") with an optional
 * visibility window. The marketplace shows a collection only while `isVisibleAt(now)`.
 */
export interface CollectionProps {
  readonly id: CollectionId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly visibleFrom: Date | null;
  readonly visibleUntil: Date | null;
  readonly sortOrder: number;
  readonly isFeatured: boolean;
  readonly coverFileId: FileId | null;
  /** Ordered: the index is the item's sortOrder. */
  readonly productIds: readonly ProductId[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly updatedBy: UserId | null;
  readonly deletedAt: Date | null;
}

export interface CreateCollectionInput {
  readonly id: CollectionId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly slug: string | null;
  readonly description: string | null;
  readonly visibleFrom: Date | null;
  readonly visibleUntil: Date | null;
  readonly sortOrder: number;
  readonly isFeatured: boolean;
  readonly coverFileId: FileId | null;
  readonly productIds: readonly ProductId[];
  readonly actorId: UserId | null;
  readonly now: Date;
}

export interface CollectionPatch {
  readonly name?: string | undefined;
  readonly slug?: string | undefined;
  readonly description?: string | null | undefined;
  readonly sortOrder?: number | undefined;
  readonly isFeatured?: boolean | undefined;
  readonly coverFileId?: FileId | null | undefined;
}

export function validateVisibilityWindow(from: Date | null, until: Date | null): Result<void> {
  if (from !== null && Number.isNaN(from.getTime())) {
    return err(CatalogErrors.InvalidVisibilityWindow({ field: 'visibleFrom' }));
  }
  if (until !== null && Number.isNaN(until.getTime())) {
    return err(CatalogErrors.InvalidVisibilityWindow({ field: 'visibleUntil' }));
  }
  if (from !== null && until !== null && until.getTime() <= from.getTime()) {
    return err(
      CatalogErrors.InvalidVisibilityWindow({
        visibleFrom: from.toISOString(),
        visibleUntil: until.toISOString(),
      }),
    );
  }
  return ok();
}

export function validateProductIds(ids: readonly ProductId[]): Result<ProductId[]> {
  const unique = [...new Set(ids)];
  if (unique.length > CATALOG_LIMITS.maxCollectionItems) {
    return err(
      CommonErrors.ValidationFailed({
        field: 'productIds',
        reason: 'too many',
        max: CATALOG_LIMITS.maxCollectionItems,
      }),
    );
  }
  return ok(unique);
}

function validateName(name: string): Result<string> {
  const value = name.trim().replace(/\s+/g, ' ');
  return value.length === 0 || value.length > COLLECTION_NAME_MAX_LENGTH
    ? err(CommonErrors.ValidationFailed({ field: 'name' }))
    : ok(value);
}

function validateDescription(description: string | null): Result<string | null> {
  const value = description?.trim() ?? '';
  if (value.length > COLLECTION_DESCRIPTION_MAX_LENGTH) {
    return err(CommonErrors.ValidationFailed({ field: 'description', reason: 'too long' }));
  }
  return ok(value.length === 0 ? null : value);
}

export class Collection {
  private props: CollectionProps;

  private constructor(props: CollectionProps) {
    this.props = props;
  }

  static create(input: CreateCollectionInput): Result<Collection> {
    const name = validateName(input.name);
    if (!name.ok) return name;
    const slug = validateSlug(input.slug ?? slugify(name.value));
    if (!slug.ok) return slug;
    const description = validateDescription(input.description);
    if (!description.ok) return description;
    const window = validateVisibilityWindow(input.visibleFrom, input.visibleUntil);
    if (!window.ok) return window;
    const productIds = validateProductIds(input.productIds);
    if (!productIds.ok) return productIds;
    return ok(
      new Collection({
        id: input.id,
        organizationId: input.organizationId,
        name: name.value,
        slug: slug.value,
        description: description.value,
        visibleFrom: input.visibleFrom,
        visibleUntil: input.visibleUntil,
        sortOrder: input.sortOrder,
        isFeatured: input.isFeatured,
        coverFileId: input.coverFileId,
        productIds: productIds.value,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        updatedBy: input.actorId,
        deletedAt: null,
      }),
    );
  }

  static rehydrate(props: CollectionProps): Collection {
    return new Collection({ ...props });
  }

  get id(): CollectionId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get version(): number {
    return this.props.version;
  }

  snapshot(): CollectionProps {
    return { ...this.props };
  }

  /** Visible when the window contains `now`; a null bound is open-ended. */
  isVisibleAt(now: Date): boolean {
    const t = now.getTime();
    const { visibleFrom, visibleUntil } = this.props;
    return (
      this.props.deletedAt === null &&
      (visibleFrom === null || visibleFrom.getTime() <= t) &&
      (visibleUntil === null || t < visibleUntil.getTime())
    );
  }

  update(patch: CollectionPatch, actorId: UserId | null, now: Date): Result<void> {
    let next = { ...this.props };
    if (patch.name !== undefined) {
      const name = validateName(patch.name);
      if (!name.ok) return name;
      next = { ...next, name: name.value };
    }
    if (patch.slug !== undefined) {
      const slug = validateSlug(patch.slug);
      if (!slug.ok) return slug;
      next = { ...next, slug: slug.value };
    }
    if (patch.description !== undefined) {
      const description = validateDescription(patch.description);
      if (!description.ok) return description;
      next = { ...next, description: description.value };
    }
    if (patch.sortOrder !== undefined) next = { ...next, sortOrder: patch.sortOrder };
    if (patch.isFeatured !== undefined) next = { ...next, isFeatured: patch.isFeatured };
    if (patch.coverFileId !== undefined) next = { ...next, coverFileId: patch.coverFileId };
    this.props = { ...next, updatedAt: now, updatedBy: actorId };
    return ok();
  }

  setProducts(ids: readonly ProductId[], actorId: UserId | null, now: Date): Result<void> {
    const productIds = validateProductIds(ids);
    if (!productIds.ok) return productIds;
    this.props = {
      ...this.props,
      productIds: productIds.value,
      updatedAt: now,
      updatedBy: actorId,
    };
    return ok();
  }

  schedule(
    visibleFrom: Date | null,
    visibleUntil: Date | null,
    actorId: UserId | null,
    now: Date,
  ): Result<void> {
    const window = validateVisibilityWindow(visibleFrom, visibleUntil);
    if (!window.ok) return window;
    this.props = { ...this.props, visibleFrom, visibleUntil, updatedAt: now, updatedBy: actorId };
    return ok();
  }

  markDeleted(actorId: UserId | null, now: Date): void {
    this.props = { ...this.props, deletedAt: now, updatedAt: now, updatedBy: actorId };
  }
}
