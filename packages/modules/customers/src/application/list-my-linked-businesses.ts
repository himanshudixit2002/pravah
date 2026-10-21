import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { toLinkedBusinessDto } from './dto';
import { type LinkedBusinessDto } from '../contracts';

/** Customer side: every business whose record of me is linked to my account. */
export class ListMyLinkedBusinessesUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<LinkedBusinessDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const businesses = await this.deps.links.listLinkedBusinesses(actor.value);
    return businesses.ok ? ok(businesses.value.map(toLinkedBusinessDto)) : businesses;
  }
}
