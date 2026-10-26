import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReceiveResultDto } from '../contracts/dtos';
import { ReceiveStockInputSchema, type ReceiveStockInput } from '../contracts/stock';
import { RECEIPT_PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { optionalLocation } from './location';
import { toReceiveResultDto } from './dto';
import { ensureAdvancedIf, ensureBasic, usesBatchesOrSerials } from './entitlements';
import { toInflowLines } from './mappers';
import { metaFromContext } from './meta';
import { receiveStock } from './stock-service';
import { parseInput } from './validate';

/**
 * Receives stock: a purchase receipt (purchasing also calls `inventory_receive` inside its own
 * function) or opening stock. Batches and serial numbers are optional and need
 * `inventory.advanced`. Idempotent by reference.
 */
export class ReceiveStockUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'entitlements'>,
  ) {}

  async execute(input: ReceiveStockInput, ctx: ActorContext): AsyncResult<ReceiveResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(ReceiveStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reference, locationId, lines, receivedAt } = parsed.value;
    const orgId = requireAt(ctx, RECEIPT_PERMISSIONS[reference.type], locationId);
    if (!orgId.ok) return orgId;
    if (reference.type === 'opening') {
      const basic = await ensureBasic(this.deps.entitlements, orgId.value);
      if (!basic.ok) return basic;
    }
    const advanced = await ensureAdvancedIf(
      this.deps.entitlements,
      orgId.value,
      usesBatchesOrSerials(lines),
    );
    if (!advanced.ok) return advanced;
    const inflows = toInflowLines(lines);
    if (!inflows.ok) return inflows;
    const outcome = await receiveStock(
      this.deps,
      {
        organizationId: orgId.value,
        locationId: optionalLocation(locationId),
        reference,
        lines: inflows.value,
        receivedAt: receivedAt === undefined ? null : new Date(receivedAt),
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toReceiveResultDto(outcome.value)) : outcome;
  }
}
