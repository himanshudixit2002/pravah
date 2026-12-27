import 'server-only';
import type {
  CatalogModule,
  MediaInput,
  OptionAxisInput,
  ProductDto,
  ProductInput,
  UpdateProductInput,
  VariantInput,
} from '@pravah/catalog';
import { err, ok, type ActorContext, type AsyncResult, type DomainError } from '@pravah/kernel';
import { withProductField } from './error-fields';

/** The parts of a product save, in the order they run. */
export const SAVE_STEPS = ['details', 'structure', 'media', 'showcase', 'collections'] as const;
export type SaveStep = (typeof SAVE_STEPS)[number];

export interface StepFailure {
  readonly step: SaveStep;
  readonly code: string;
}

export interface SaveOutcome {
  readonly product: ProductDto;
  /** The step that failed after earlier steps were saved; later steps did not run. */
  readonly failed: StepFailure | null;
}

export interface StructureChange {
  readonly hasVariants: boolean;
  readonly optionAxes: OptionAxisInput[];
  readonly variants: VariantInput[];
}

export interface ShowcaseChange {
  readonly published: boolean;
  readonly featured: boolean;
}

export interface CollectionChange {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export interface ProductChanges {
  readonly details?: Omit<UpdateProductInput, 'productId' | 'expectedVersion'> | undefined;
  readonly structure?: StructureChange | undefined;
  readonly media?: MediaInput[] | undefined;
  readonly showcase?: ShowcaseChange | undefined;
  readonly collections?: CollectionChange | undefined;
}

type StepResult = AsyncResult<ProductDto>;

/** Publish, unpublish or (re)feature so the product ends in the requested showcase state. */
async function applyShowcase(
  catalog: CatalogModule,
  ctx: ActorContext,
  product: ProductDto,
  change: ShowcaseChange,
): StepResult {
  const productId = product.id;
  if (!change.published) {
    return product.isPublished
      ? catalog.unpublishProduct.execute({ productId }, ctx)
      : ok(product);
  }
  if (!product.isPublished) {
    return catalog.publishToMarketplace.execute({ productId, featured: change.featured }, ctx);
  }
  return product.isFeatured === change.featured
    ? ok(product)
    : catalog.featureProduct.execute({ productId, featured: change.featured }, ctx);
}

/**
 * Adds the product to, or removes it from, each collection (reading each collection's current
 * list and version first, so a concurrent edit of another product's membership is kept).
 */
async function applyCollections(
  catalog: CatalogModule,
  ctx: ActorContext,
  product: ProductDto,
  change: CollectionChange,
): StepResult {
  const ids = [...new Set([...change.add, ...change.remove])];
  for (const collectionId of ids) {
    const collection = await catalog.getCollection.execute({ collectionId }, ctx);
    if (!collection.ok) return collection;
    const current = collection.value.productIds;
    const productIds = change.add.includes(collectionId)
      ? current.includes(product.id)
        ? current
        : [...current, product.id]
      : current.filter((id) => id !== product.id);
    if (productIds.length === current.length && productIds.every((id, i) => id === current[i])) {
      continue;
    }
    const updated = await catalog.updateCollection.execute(
      { collectionId, expectedVersion: collection.value.version, productIds },
      ctx,
    );
    if (!updated.ok) return updated;
  }
  return ok(product);
}

function fail(
  error: DomainError,
  step: SaveStep,
  saved: ProductDto | null,
  context: Parameters<typeof withProductField>[1],
): Awaited<AsyncResult<SaveOutcome>> {
  if (saved === null) return err(withProductField(error, context));
  return ok({ product: saved, failed: { step, code: error.code } });
}

/**
 * Saves the changed parts of an existing product one use case at a time, each with the version
 * the previous one returned: details, then variants and prices, then media (publishing needs an
 * active product with an image), then the showcase, then collection membership. A failure in the
 * first step that runs fails the whole save; a later failure keeps what was saved and reports the
 * step, so the editor can keep the unsaved parts and retry them.
 */
export async function saveProductChanges(
  catalog: CatalogModule,
  ctx: ActorContext,
  input: { readonly productId: string; readonly expectedVersion: number; readonly changes: ProductChanges },
): AsyncResult<SaveOutcome> {
  const { productId, changes } = input;
  const context = { variants: changes.structure?.variants };
  let saved: ProductDto | null = null;
  let version = input.expectedVersion;
  const run = async (step: SaveStep, action: () => StepResult) => {
    const result = await action();
    if (result.ok) {
      saved = result.value;
      version = result.value.version;
      return null;
    }
    return fail(result.error, step, saved, context);
  };

  if (changes.details) {
    const details = changes.details;
    const failure = await run('details', () =>
      catalog.updateProduct.execute({ productId, expectedVersion: version, ...details }, ctx),
    );
    if (failure) return failure;
  }
  if (changes.structure) {
    const structure = changes.structure;
    const failure = await run('structure', () =>
      catalog.setVariants.execute({ productId, expectedVersion: version, ...structure }, ctx),
    );
    if (failure) return failure;
  }
  if (changes.media) {
    const media = changes.media;
    const failure = await run('media', () =>
      catalog.uploadMedia.execute({ productId, expectedVersion: version, media }, ctx),
    );
    if (failure) return failure;
  }
  const current = async (): StepResult =>
    saved === null ? catalog.getProduct.execute({ productId }, ctx) : ok(saved);
  if (changes.showcase) {
    const showcase = changes.showcase;
    const failure = await run('showcase', async () => {
      const product = await current();
      return product.ok ? applyShowcase(catalog, ctx, product.value, showcase) : product;
    });
    if (failure) return failure;
  }
  if (changes.collections) {
    const collections = changes.collections;
    const failure = await run('collections', async () => {
      const product = await current();
      return product.ok ? applyCollections(catalog, ctx, product.value, collections) : product;
    });
    if (failure) return failure;
  }
  const product = await current();
  if (!product.ok) return product;
  return ok({ product: product.value, failed: null });
}

export interface CreateOutcome {
  readonly product: ProductDto;
  readonly failed: StepFailure | null;
}

/**
 * Creates a product, then publishes it and adds it to collections when asked. The product exists
 * once the first step succeeds; a failure after that is reported with the created product.
 */
export async function createProductWithExtras(
  catalog: CatalogModule,
  ctx: ActorContext,
  input: {
    readonly product: ProductInput;
    readonly showcase?: ShowcaseChange | undefined;
    readonly collections?: CollectionChange | undefined;
  },
): AsyncResult<CreateOutcome> {
  const created = await catalog.createProduct.execute(input.product, ctx);
  if (!created.ok) return err(withProductField(created.error, { variants: input.product.variants }));
  if (!input.showcase?.published && !input.collections?.add.length) {
    return ok({ product: created.value, failed: null });
  }
  const rest = await saveProductChanges(catalog, ctx, {
    productId: created.value.id,
    expectedVersion: created.value.version,
    changes: {
      ...(input.showcase?.published ? { showcase: input.showcase } : {}),
      ...(input.collections?.add.length ? { collections: input.collections } : {}),
    },
  });
  if (rest.ok) return rest;
  const step: SaveStep = input.showcase?.published ? 'showcase' : 'collections';
  return ok({ product: created.value, failed: { step, code: rest.error.code } });
}
