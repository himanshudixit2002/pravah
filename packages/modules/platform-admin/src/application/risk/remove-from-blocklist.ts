import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireReason } from '../../domain/validation';
import {
  RemoveFromBlocklistInputSchema,
  type BlocklistEntryDto,
  type RemoveFromBlocklistInput,
} from '../../contracts/blocklist';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBlocklistEntryDto } from '../dto';
import { parseInput } from '../validate';

/** Lifts a block; the removed entry stays in the audit entry's `before` snapshot. */
export class RemoveFromBlocklistUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'blocklist'>) {}

  async execute(
    input: RemoveFromBlocklistInput,
    ctx: ActorContext,
  ): AsyncResult<BlocklistEntryDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(RemoveFromBlocklistInputSchema, input);
    if (!parsed.ok) return parsed;
    const reason = requireReason(parsed.value.reason);
    if (!reason.ok) return reason;
    const removed = await this.deps.blocklist.remove(
      parsed.value.entryId,
      reason.value,
      writeMeta(ctx, admin.value),
    );
    if (!removed.ok) return removed;
    return ok(toBlocklistEntryDto(removed.value, ctx.clock.now()));
  }
}
