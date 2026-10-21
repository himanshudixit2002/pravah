import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCollection, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCollectionDto } from './dto';
import { parseInput } from './validate';
import {
  DeleteCollectionInputSchema,
  type CollectionDto,
  type DeleteCollectionInput,
} from '../contracts/collection';

/** Soft-deletes a collection; it disappears from listings and the storefront. */
export class DeleteCollectionUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'collections'>) {}

  async execute(input: DeleteCollectionInput, ctx: ActorContext): AsyncResult<CollectionDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(DeleteCollectionInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadCollection(this.deps, member.value, parsed.value.collectionId);
    if (!loaded.ok) return loaded;
    const version = requireVersion(loaded.value, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const now = ctx.clock.now();
    loaded.value.markDeleted(ctx.actorId, now);
    const saved = await this.deps.collections.save(loaded.value);
    if (!saved.ok) return saved;
    return ok(toCollectionDto(saved.value, now));
  }
}
