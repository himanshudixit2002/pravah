import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type SerialDto } from '../../contracts/dtos';
import { LookupSerialInputSchema, type LookupSerialInput } from '../../contracts/queries';
import { INVENTORY_FEATURES } from '../../domain/types';
import { PERMISSIONS, requireAny } from '../access';
import { type InventoryDeps } from '../deps';
import { toSerialDto } from '../dto';
import { parseInput } from '../validate';

/** Finds one serialised unit: product, status and where it is. Plan feature `inventory.advanced`. */
export class LookupSerialQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'serials' | 'entitlements'>) {}

  async execute(input: LookupSerialInput, ctx: ActorContext): AsyncResult<SerialDto | null> {
    const orgId = requireAny(ctx, [PERMISSIONS.view]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(LookupSerialInputSchema, input);
    if (!parsed.ok) return parsed;
    const advanced = await ensureFeature(
      this.deps.entitlements,
      orgId.value,
      INVENTORY_FEATURES.advanced,
    );
    if (!advanced.ok) return advanced;
    const found = await this.deps.serials.lookup(orgId.value, parsed.value.serial);
    if (!found.ok) return found;
    return ok(found.value === null ? null : toSerialDto(found.value));
  }
}
