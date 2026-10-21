import { asId, ensureFeature, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember, requireProductsExist } from './access';
import { PERMISSIONS, SHOWCASE_FEATURE, type CatalogDeps } from './deps';
import { toCollectionDto } from './dto';
import { chooseSlug } from './mappers';
import { parseInput } from './validate';
import {
  CreateCollectionInputSchema,
  type CollectionDto,
  type CreateCollectionInput,
} from '../contracts/collection';
import { Collection } from '../domain/collection';
import { CatalogErrors } from '../domain/errors';

/** Creates a curated collection; needs the `marketplace.showcase` plan feature. */
export class CreateCollectionUseCase {
  constructor(
    private readonly deps: Pick<CatalogDeps, 'collections' | 'products' | 'entitlements' | 'ids'>,
  ) {}

  async execute(input: CreateCollectionInput, ctx: ActorContext): AsyncResult<CollectionDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(CreateCollectionInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, organizationId, SHOWCASE_FEATURE);
    if (!feature.ok) return feature;
    const products = await requireProductsExist(this.deps, organizationId, parsed.value.productIds);
    if (!products.ok) return products;
    const slug = await chooseSlug(
      (candidate) => this.deps.collections.slugExists(organizationId, candidate),
      parsed.value.slug,
      parsed.value.name,
      (taken) => err(CatalogErrors.SlugTaken({ slug: taken })),
    );
    if (!slug.ok) return slug;
    const collection = Collection.create({
      id: this.deps.ids.next(),
      organizationId,
      name: parsed.value.name,
      slug: slug.value,
      description: parsed.value.description,
      visibleFrom: parsed.value.visibleFrom === null ? null : new Date(parsed.value.visibleFrom),
      visibleUntil: parsed.value.visibleUntil === null ? null : new Date(parsed.value.visibleUntil),
      sortOrder: parsed.value.sortOrder,
      isFeatured: parsed.value.isFeatured,
      coverFileId: parsed.value.coverFileId === null ? null : asId(parsed.value.coverFileId),
      productIds: parsed.value.productIds.map((id) => asId(id)),
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!collection.ok) return collection;
    const inserted = await this.deps.collections.insert(collection.value);
    if (!inserted.ok) return inserted;
    return ok(toCollectionDto(inserted.value, ctx.clock.now()));
  }
}
