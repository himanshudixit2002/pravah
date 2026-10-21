import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCollection, requireMember, requireProductsExist, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCollectionDto } from './dto';
import { parseInput } from './validate';
import {
  UpdateCollectionInputSchema,
  type CollectionDto,
  type UpdateCollectionInput,
} from '../contracts/collection';
import { CatalogErrors } from '../domain/errors';

/** Edits a collection's details and, when given, replaces its ordered product list. */
export class UpdateCollectionUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'collections' | 'products'>) {}

  async execute(input: UpdateCollectionInput, ctx: ActorContext): AsyncResult<CollectionDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(UpdateCollectionInputSchema, input);
    if (!parsed.ok) return parsed;
    const patch = parsed.value;
    const loaded = await loadCollection(this.deps, organizationId, patch.collectionId);
    if (!loaded.ok) return loaded;
    const collection = loaded.value;
    const version = requireVersion(collection, patch.expectedVersion);
    if (!version.ok) return version;
    if (patch.slug !== undefined && patch.slug !== collection.snapshot().slug) {
      const taken = await this.deps.collections.slugExists(
        organizationId,
        patch.slug,
        collection.id,
      );
      if (!taken.ok) return taken;
      if (taken.value) return err(CatalogErrors.SlugTaken({ slug: patch.slug }));
    }
    const now = ctx.clock.now();
    const updated = collection.update(
      {
        name: patch.name,
        slug: patch.slug,
        description: patch.description,
        sortOrder: patch.sortOrder,
        isFeatured: patch.isFeatured,
        coverFileId:
          patch.coverFileId === undefined
            ? undefined
            : patch.coverFileId === null
              ? null
              : asId(patch.coverFileId),
      },
      ctx.actorId,
      now,
    );
    if (!updated.ok) return updated;
    if (patch.productIds !== undefined) {
      const exist = await requireProductsExist(this.deps, organizationId, patch.productIds);
      if (!exist.ok) return exist;
      const set = collection.setProducts(
        patch.productIds.map((id) => asId(id)),
        ctx.actorId,
        now,
      );
      if (!set.ok) return set;
    }
    const saved = await this.deps.collections.save(collection);
    if (!saved.ok) return saved;
    return ok(toCollectionDto(saved.value, now));
  }
}
