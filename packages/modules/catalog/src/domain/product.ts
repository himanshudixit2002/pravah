import { ProductPublished, ProductUnpublished, ProductUpdated } from '@pravah/events';
import { type EventEnvelope } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { CatalogErrors } from './errors';
import {
  buildMedia,
  hasImage,
  primaryImageOf,
  type MediaDraft,
  type ProductMediaProps,
} from './media';
import { validatePricing, type Pricing } from './pricing';
import { changedDetailFields, validateDetails, type ProductDetails } from './product-details';
import { ProductSnapshot } from './product-snapshot';
import { eventForStatus, transition, type ProductTransitionEvent } from './state-machine';
import {
  type FileId,
  type MediaId,
  type ProductId,
  type ProductStatus,
  type VariantId,
} from './types';
import {
  activeVariants,
  buildVariants,
  defaultVariant,
  type OptionAxis,
  type VariantDraft,
  type VariantProps,
} from './variant';

export interface ProductProps extends ProductDetails {
  readonly id: ProductId;
  readonly organizationId: OrganizationId;
  readonly status: ProductStatus;
  readonly hasVariants: boolean;
  readonly optionAxes: readonly OptionAxis[];
  readonly isPublished: boolean;
  readonly isFeatured: boolean;
  readonly publishedAt: Date | null;
  readonly primaryImageFileId: FileId | null;
  readonly variants: readonly VariantProps[];
  readonly media: readonly ProductMediaProps[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly updatedBy: UserId | null;
  readonly deletedAt: Date | null;
}

/** Who changes what and when; `nextEventId` is drawn once per raised event. */
export interface MutationMeta {
  readonly now: Date;
  readonly actorId: UserId | null;
  readonly correlationId: string;
  nextEventId(): string;
}

export interface CreateProductInput {
  readonly id: ProductId;
  readonly organizationId: OrganizationId;
  readonly details: ProductDetails;
  readonly status: 'draft' | 'active';
  readonly hasVariants: boolean;
  readonly optionAxes: readonly OptionAxis[];
  readonly variants: readonly VariantDraft[];
  readonly media: readonly MediaDraft[];
  readonly newVariantId: () => VariantId;
  readonly newMediaId: () => MediaId;
  readonly actorId: UserId | null;
  readonly now: Date;
}

export interface SetVariantsInput {
  readonly hasVariants: boolean;
  readonly optionAxes: readonly OptionAxis[];
  readonly variants: readonly VariantDraft[];
  readonly newVariantId: () => VariantId;
}

export interface PricingEntry {
  readonly variantId: VariantId;
  readonly pricing: Pricing;
}

/**
 * The product aggregate: details, option axes with variants (each with its own SKU, barcode and
 * pricing), media, marketplace flags and the status machine. Every mutation validates the whole
 * aggregate and records the domain events the unit of work publishes with the write.
 */
export class Product {
  private props: ProductProps;
  private readonly events: EventEnvelope[] = [];

  private constructor(props: ProductProps) {
    this.props = props;
  }

  static create(input: CreateProductInput): Result<Product> {
    const details = validateDetails(input.details);
    if (!details.ok) return details;
    const variants = buildVariants({
      hasVariants: input.hasVariants,
      optionAxes: input.optionAxes,
      drafts: input.variants,
      existing: [],
      newId: input.newVariantId,
      now: input.now,
    });
    if (!variants.ok) return variants;
    const media = buildMedia(input.media, [], input.newMediaId);
    if (!media.ok) return media;
    return ok(
      new Product({
        ...details.value,
        id: input.id,
        organizationId: input.organizationId,
        status: input.status,
        hasVariants: input.hasVariants,
        optionAxes: variants.value.axes,
        isPublished: false,
        isFeatured: false,
        publishedAt: null,
        primaryImageFileId: primaryImageOf(media.value),
        variants: variants.value.variants,
        media: media.value,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        updatedBy: input.actorId,
        deletedAt: null,
      }),
    );
  }

  /** Rebuilds a product from persisted state without validation. */
  static rehydrate(props: ProductProps): Product {
    return new Product({ ...props });
  }

  get id(): ProductId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get status(): ProductStatus {
    return this.props.status;
  }

  get version(): number {
    return this.props.version;
  }

  get isPublished(): boolean {
    return this.props.isPublished;
  }

  get activeVariants(): VariantProps[] {
    return activeVariants(this.props.variants);
  }

  get defaultVariant(): VariantProps | null {
    return defaultVariant(this.props.variants);
  }

  snapshot(): ProductProps {
    return { ...this.props };
  }

  findVariant(id: VariantId): VariantProps | null {
    return this.props.variants.find((v) => v.id === id) ?? null;
  }

  /** The facts a document line freezes for one variant. */
  snapshotFor(variantId: VariantId, categoryPath: string | null): Result<ProductSnapshot> {
    const variant = this.findVariant(variantId);
    if (variant === null) return err(CatalogErrors.VariantNotFound({ variantId }));
    const p = this.props;
    return ok(
      ProductSnapshot.of({
        productId: p.id,
        variantId: variant.id,
        type: p.type,
        name: p.name,
        variantName: variant.name,
        sku: variant.sku,
        barcode: variant.barcode,
        hsnSac: p.tax.hsnSac,
        unit: p.unit,
        taxRateBasisPoints: p.tax.taxRateBasisPoints,
        cessBasisPoints: p.tax.cessBasisPoints,
        isTaxInclusive: p.tax.isTaxInclusive,
        sellingPrice: variant.pricing.selling,
        mrp: variant.pricing.mrp,
        costPrice: variant.pricing.cost,
        wholesaleTiers: variant.pricing.wholesaleTiers,
        categoryId: p.categoryId,
        categoryPath,
      }),
    );
  }

  /** Replaces the editable details; status changes between draft and active go through the machine. */
  updateDetails(
    details: ProductDetails,
    status: 'draft' | 'active' | undefined,
    meta: MutationMeta,
  ): Result<void> {
    const editable = this.requireEditable();
    if (!editable.ok) return editable;
    const validated = validateDetails(details);
    if (!validated.ok) return validated;
    const changed = changedDetailFields(this.props, validated.value);
    let nextStatus = this.props.status;
    if (status !== undefined) {
      const event = eventForStatus(this.props.status, status);
      if (event !== null) {
        const moved = this.applyTransition(event);
        if (!moved.ok) return moved;
        nextStatus = moved.value;
        changed.push('status');
      }
    }
    if (changed.length === 0) return ok();
    this.props = { ...this.props, ...validated.value, status: nextStatus, ...this.touch(meta) };
    if (nextStatus !== 'active' && this.props.isPublished) this.dropPublication(meta);
    this.emitUpdated(changed, meta);
    return ok();
  }

  setVariants(input: SetVariantsInput, meta: MutationMeta): Result<void> {
    const editable = this.requireEditable();
    if (!editable.ok) return editable;
    const built = buildVariants({
      hasVariants: input.hasVariants,
      optionAxes: input.optionAxes,
      drafts: input.variants,
      existing: this.props.variants,
      newId: input.newVariantId,
      now: meta.now,
    });
    if (!built.ok) return built;
    this.props = {
      ...this.props,
      hasVariants: input.hasVariants,
      optionAxes: built.value.axes,
      variants: built.value.variants,
      ...this.touch(meta),
    };
    this.emitUpdated(['variants'], meta);
    return ok();
  }

  setPricing(entries: readonly PricingEntry[], meta: MutationMeta): Result<void> {
    const editable = this.requireEditable();
    if (!editable.ok) return editable;
    const variants = [...this.props.variants];
    for (const entry of entries) {
      const index = variants.findIndex((v) => v.id === entry.variantId && v.isActive);
      const current = variants[index];
      if (current === undefined)
        return err(CatalogErrors.VariantNotFound({ variantId: entry.variantId }));
      const pricing = validatePricing(entry.pricing);
      if (!pricing.ok) return pricing;
      variants[index] = { ...current, pricing: pricing.value, updatedAt: meta.now };
    }
    this.props = { ...this.props, variants, ...this.touch(meta) };
    this.emitUpdated(['pricing'], meta);
    return ok();
  }

  /** Attaches, reorders and picks the primary image; a published product must keep an image. */
  setMedia(
    drafts: readonly MediaDraft[],
    newMediaId: () => MediaId,
    meta: MutationMeta,
  ): Result<void> {
    const editable = this.requireEditable();
    if (!editable.ok) return editable;
    const media = buildMedia(drafts, this.props.media, newMediaId);
    if (!media.ok) return media;
    if (this.props.isPublished && !hasImage(media.value)) {
      return err(CatalogErrors.MediaRequired({ productId: this.props.id }));
    }
    this.props = {
      ...this.props,
      media: media.value,
      primaryImageFileId: primaryImageOf(media.value),
      ...this.touch(meta),
    };
    this.emitUpdated(['media'], meta);
    return ok();
  }

  /** Lists on the marketplace; requires an active product with at least one image. */
  publish(featured: boolean, meta: MutationMeta): Result<void> {
    if (this.props.status !== 'active') {
      return err(CatalogErrors.NotPublishable({ status: this.props.status }));
    }
    if (!hasImage(this.props.media))
      return err(CatalogErrors.MediaRequired({ productId: this.props.id }));
    if (this.props.isPublished) return this.setFeatured(featured, meta);
    this.props = {
      ...this.props,
      isPublished: true,
      isFeatured: featured,
      publishedAt: meta.now,
      ...this.touch(meta),
    };
    this.events.push(
      ProductPublished.create(
        { organizationId: this.props.organizationId, productId: this.props.id },
        this.eventMeta(meta),
      ),
    );
    return ok();
  }

  /** Removes the product from the marketplace; a no-op when it was never published. */
  unpublish(meta: MutationMeta): Result<void> {
    if (!this.props.isPublished) return ok();
    this.props = { ...this.props, ...this.touch(meta) };
    this.dropPublication(meta);
    return ok();
  }

  setFeatured(featured: boolean, meta: MutationMeta): Result<void> {
    if (!this.props.isPublished)
      return err(CatalogErrors.NotPublished({ productId: this.props.id }));
    if (this.props.isFeatured === featured) return ok();
    this.props = { ...this.props, isFeatured: featured, ...this.touch(meta) };
    this.emitUpdated(['isFeatured'], meta);
    return ok();
  }

  /** Archiving unpublishes and soft-deletes; documents keep their snapshots. */
  archive(meta: MutationMeta): Result<void> {
    const next = this.applyTransition('archive');
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, deletedAt: meta.now, ...this.touch(meta) };
    if (this.props.isPublished) this.dropPublication(meta);
    this.emitUpdated(['status'], meta);
    return ok();
  }

  restore(meta: MutationMeta): Result<void> {
    const next = this.applyTransition('restore');
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, deletedAt: null, ...this.touch(meta) };
    this.emitUpdated(['status'], meta);
    return ok();
  }

  /** Hands collected events to the unit of work and clears them. */
  pullEvents(): EventEnvelope[] {
    return this.events.splice(0, this.events.length);
  }

  /** Replaces state after a repository round trip (version bump, server-side defaults). */
  replaceProps(props: ProductProps): void {
    this.props = { ...props };
  }

  /** Mutations shared with bulk edit; kept protected-by-convention for the bulk module. */
  applyProps(
    patch: Partial<Pick<ProductProps, 'variants' | 'tax' | 'categoryId' | 'tags' | 'status'>>,
    changed: readonly string[],
    meta: MutationMeta,
  ): void {
    this.props = { ...this.props, ...patch, ...this.touch(meta) };
    if (this.props.status !== 'active' && this.props.isPublished) this.dropPublication(meta);
    this.emitUpdated(changed, meta);
  }

  applyTransition(event: ProductTransitionEvent): Result<ProductStatus> {
    return transition(this.props.status, event);
  }

  /** Archived products are frozen history: restore first, then edit. */
  private requireEditable(): Result<void> {
    return this.props.status === 'archived'
      ? err(CommonErrors.InvalidStateTransition({ from: 'archived', event: 'edit' }))
      : ok();
  }

  private touch(meta: MutationMeta): Pick<ProductProps, 'updatedAt' | 'updatedBy'> {
    return { updatedAt: meta.now, updatedBy: meta.actorId };
  }

  /** Leaving the marketplace clears every publish fact, as the SQL check `published_at` ⇔ published requires. */
  private dropPublication(meta: MutationMeta): void {
    this.props = { ...this.props, isPublished: false, isFeatured: false, publishedAt: null };
    this.events.push(
      ProductUnpublished.create(
        { organizationId: this.props.organizationId, productId: this.props.id },
        this.eventMeta(meta),
      ),
    );
  }

  private emitUpdated(changedFields: readonly string[], meta: MutationMeta): void {
    this.events.push(
      ProductUpdated.create(
        {
          organizationId: this.props.organizationId,
          productId: this.props.id,
          changedFields: [...changedFields],
        },
        this.eventMeta(meta),
      ),
    );
  }

  private eventMeta(meta: MutationMeta) {
    return {
      id: meta.nextEventId(),
      occurredAt: meta.now,
      organizationId: this.props.organizationId,
      actorId: meta.actorId,
      correlationId: meta.correlationId,
    };
  }
}
