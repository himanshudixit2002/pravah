import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCollection, requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toCollectionDto } from '../dto';
import { parseInput } from '../validate';
import { type CollectionDto } from '../../contracts/collection';
import {
  GetCollectionInputSchema,
  ListCollectionsInputSchema,
  type GetCollectionInput,
  type ListCollectionsInput,
} from '../../contracts/queries';

export class GetCollectionQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'collections'>) {}

  async execute(input: GetCollectionInput, ctx: ActorContext): AsyncResult<CollectionDto> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(GetCollectionInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadCollection(this.deps, member.value, parsed.value.collectionId);
    if (!loaded.ok) return loaded;
    return ok(toCollectionDto(loaded.value, ctx.clock.now()));
  }
}

/** Collections of the organization, optionally only those visible at this moment. */
export class ListCollectionsQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'collections'>) {}

  async execute(input: ListCollectionsInput, ctx: ActorContext): AsyncResult<CollectionDto[]> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(ListCollectionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const list = await this.deps.collections.list(
      member.value,
      parsed.value.visibleOnly ? { visibleAt: now } : {},
    );
    if (!list.ok) return list;
    return ok(list.value.map((c) => toCollectionDto(c, now)));
  }
}
