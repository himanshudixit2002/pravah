import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CreateTransferInputSchema,
  type CreateTransferInput,
  type TransferDto,
} from '../contracts/transfer';
import { PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { toTransferDto } from './dto';
import { ensureAdvancedIf, ensureFull, usesBatchesOrSerials } from './entitlements';
import { toTransferLines } from './mappers';
import { metaFromContext } from './meta';
import { parseInput } from './validate';

/**
 * Drafts a transfer between two branches (`inventory.transfer`, plan feature `inventory.full`).
 * The draft is numbered from the TRF series and moves no stock until it is dispatched. A client
 * transfer id makes the call idempotent.
 */
export class CreateTransferUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'transfers' | 'entitlements' | 'ids'>) {}

  async execute(input: CreateTransferInput, ctx: ActorContext): AsyncResult<TransferDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(CreateTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const orgId = requireAt(ctx, [PERMISSIONS.transfer], parsed.value.fromLocationId);
    if (!orgId.ok) return orgId;
    const full = await ensureFull(this.deps.entitlements, orgId.value);
    if (!full.ok) return full;
    const advanced = await ensureAdvancedIf(
      this.deps.entitlements,
      orgId.value,
      usesBatchesOrSerials(parsed.value.lines),
    );
    if (!advanced.ok) return advanced;
    const created = await this.deps.transfers.create(
      {
        organizationId: orgId.value,
        transferId:
          parsed.value.transferId === undefined
            ? this.deps.ids.next<'StockTransferId'>()
            : asId<'StockTransferId'>(parsed.value.transferId),
        fromLocationId: asId<'BranchId'>(parsed.value.fromLocationId),
        toLocationId: asId<'BranchId'>(parsed.value.toLocationId),
        lines: toTransferLines(parsed.value.lines),
        notes: parsed.value.notes ?? null,
      },
      metaFromContext(ctx),
    );
    return created.ok ? ok(toTransferDto(created.value)) : created;
  }
}
