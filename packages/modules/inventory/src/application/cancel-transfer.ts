import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CancelTransferInputSchema,
  type CancelTransferInput,
  type TransferDto,
} from '../contracts/transfer';
import { type InventoryDeps } from './deps';
import { toTransferDto } from './dto';
import { metaFromContext } from './meta';
import { runTransfer } from './stock-service';
import { loadTransferFor } from './transfer-access';
import { parseInput } from './validate';

/** Cancels a draft, or calls a dispatched transfer's in-transit units back to the source. */
export class CancelTransferUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'transfers' | 'entitlements' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: CancelTransferInput, ctx: ActorContext): AsyncResult<TransferDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(CancelTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const transferId = asId<'StockTransferId'>(parsed.value.transferId);
    const loaded = await loadTransferFor(this.deps, ctx, transferId, 'from');
    if (!loaded.ok) return loaded;
    const outcome = await runTransfer(
      this.deps,
      {
        organizationId: loaded.value.organizationId,
        transferId,
        reason: parsed.value.reason ?? null,
        expectedVersion: parsed.value.expectedVersion ?? null,
      },
      metaFromContext(ctx),
      (command, meta) => this.deps.transfers.cancel(command, meta),
    );
    return outcome.ok ? ok(toTransferDto(outcome.value.transfer)) : outcome;
  }
}
