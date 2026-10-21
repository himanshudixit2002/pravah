import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCollection, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCollectionDto } from './dto';
import { parseInput } from './validate';
import {
  ScheduleCollectionInputSchema,
  type CollectionDto,
  type ScheduleCollectionInput,
} from '../contracts/collection';

/** Sets the visibility window; either bound may be open. */
export class ScheduleCollectionUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'collections'>) {}

  async execute(input: ScheduleCollectionInput, ctx: ActorContext): AsyncResult<CollectionDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(ScheduleCollectionInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadCollection(this.deps, member.value, parsed.value.collectionId);
    if (!loaded.ok) return loaded;
    const version = requireVersion(loaded.value, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const now = ctx.clock.now();
    const scheduled = loaded.value.schedule(
      parsed.value.visibleFrom === null ? null : new Date(parsed.value.visibleFrom),
      parsed.value.visibleUntil === null ? null : new Date(parsed.value.visibleUntil),
      ctx.actorId,
      now,
    );
    if (!scheduled.ok) return scheduled;
    const saved = await this.deps.collections.save(loaded.value);
    if (!saved.ok) return saved;
    return ok(toCollectionDto(saved.value, now));
  }
}
