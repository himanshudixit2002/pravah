import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  DispatchTransferInputSchema,
  type DispatchTransferInput,
  type TransferDto,
} from '../contracts/transfer';
import { type InventoryDeps } from './deps';
import { toTransferDto } from './dto';
import { metaFromContext } from './meta';
import { runTransfer } from './stock-service';
import { loadTransferFor } from './transfer-access';
import { parseInput } from './validate';

/**
 * Sends a draft: stock leaves the source at its cost (row-locked, non-negative policy applies),
 * becomes incoming at the destination and serials go in transit.
 */
export class DispatchTransferUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'transfers' | 'entitlements' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: DispatchTransferInput, ctx: ActorContext): AsyncResult<TransferDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(DispatchTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const transferId = asId<'StockTransferId'>(parsed.value.transferId);
    const loaded = await loadTransferFor(this.deps, ctx, transferId, 'from');
    if (!loaded.ok) return loaded;
    const outcome = await runTransfer(
      this.deps,
      {
        organizationId: loaded.value.organizationId,
        transferId,
        expectedVersion: parsed.value.expectedVersion ?? null,
      },
      metaFromContext(ctx),
      (command, meta) => this.deps.transfers.dispatch(command, meta),
    );
    return outcome.ok ? ok(toTransferDto(outcome.value.transfer)) : outcome;
  }
}
