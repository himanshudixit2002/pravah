import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateBlocklistEntry } from '../../domain/blocklist';
import {
  AddToBlocklistInputSchema,
  type AddToBlocklistInput,
  type BlocklistEntryDto,
} from '../../contracts/blocklist';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBlocklistEntryDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Blocks a phone, email, device, IP or user, forever or until `expiresAt`. The value is normalised
 * first so every spelling of the same phone hits one entry; rewards and engagement see it at once
 * through `BlocklistLookup`.
 */
export class AddToBlocklistUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'blocklist'>) {}

  async execute(input: AddToBlocklistInput, ctx: ActorContext): AsyncResult<BlocklistEntryDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(AddToBlocklistInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const entry = validateBlocklistEntry(
      {
        kind: parsed.value.kind,
        value: parsed.value.value,
        reason: parsed.value.reason,
        expiresAt: parsed.value.expiresAt ? new Date(parsed.value.expiresAt) : null,
      },
      now,
    );
    if (!entry.ok) return entry;
    const added = await this.deps.blocklist.add(entry.value, writeMeta(ctx, admin.value));
    if (!added.ok) return added;
    return ok(toBlocklistEntryDto(added.value, now));
  }
}
