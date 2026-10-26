import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  BlocklistLookupInputSchema,
  type BlocklistLookupInput,
  type BlocklistMatchDto,
} from '../../contracts/blocklist';
import { requireAdminOrService } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBlocklistMatchDto } from '../dto';
import { parseInput } from '../validate';

/**
 * `BlocklistLookup.match` behind a process boundary: the admin console's "is this blocked?" box
 * and edge functions. End users never call it (it would let anyone probe the blocklist).
 */
export class CheckBlocklistQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'blocklistLookup'>) {}

  async execute(
    input: BlocklistLookupInput,
    ctx: ActorContext,
  ): AsyncResult<readonly BlocklistMatchDto[]> {
    const allowed = requireAdminOrService(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(BlocklistLookupInputSchema, input);
    if (!parsed.ok) return parsed;
    const matches = await this.deps.blocklistLookup.match(parsed.value.candidates);
    if (!matches.ok) return matches;
    return ok(matches.value.map(toBlocklistMatchDto));
  }
}
