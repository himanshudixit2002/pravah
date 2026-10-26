import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ReceiveTransferInputSchema,
  type ReceiveTransferInput,
  type TransferDto,
} from '../contracts/transfer';
import { type InventoryDeps } from './deps';
import { toTransferDto } from './dto';
import { toReceiveRequests } from './mappers';
import { metaFromContext } from './meta';
import { runTransfer } from './stock-service';
import { loadTransferFor } from './transfer-access';
import { parseInput } from './validate';

/**
 * Receives a dispatched transfer at the destination, in full or in parts. The receipt id is the
 * idempotency key: a retried receipt changes nothing.
 */
export class ReceiveTransferUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'transfers' | 'entitlements' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: ReceiveTransferInput, ctx: ActorContext): AsyncResult<TransferDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(ReceiveTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const transferId = asId<'StockTransferId'>(parsed.value.transferId);
    const loaded = await loadTransferFor(this.deps, ctx, transferId, 'to');
    if (!loaded.ok) return loaded;
    const { lines } = parsed.value;
    const outcome = await runTransfer(
      this.deps,
      {
        organizationId: loaded.value.organizationId,
        transferId,
        receiptId: parsed.value.receiptId,
        lines: lines === undefined || lines === null ? null : toReceiveRequests(lines),
        expectedVersion: parsed.value.expectedVersion ?? null,
      },
      metaFromContext(ctx),
      (command, meta) => this.deps.transfers.receive(command, meta),
    );
    return outcome.ok ? ok(toTransferDto(outcome.value.transfer)) : outcome;
  }
}
