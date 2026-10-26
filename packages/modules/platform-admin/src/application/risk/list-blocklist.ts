import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListBlocklistInputSchema,
  type BlocklistPageDto,
  type ListBlocklistInput,
} from '../../contracts/blocklist';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toBlocklistEntryDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Blocklist entries, newest first; expired ones only when asked for. */
export class ListBlocklistQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'blocklist'>) {}

  async execute(input: ListBlocklistInput, ctx: ActorContext): AsyncResult<BlocklistPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListBlocklistInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.blocklist.list(
      {
        kind: parsed.value.kind,
        query: parsed.value.query === '' ? undefined : parsed.value.query,
        includeExpired: parsed.value.includeExpired,
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    const now = ctx.clock.now();
    return ok(mapPage(page.value, (e) => toBlocklistEntryDto(e, now)));
  }
}
