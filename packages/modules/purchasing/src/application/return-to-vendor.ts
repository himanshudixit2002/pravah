import { requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ReturnToVendorInputSchema,
  type DebitNoteDto,
  type ReturnToVendorInput,
} from '../contracts/settlements';
import { PERMISSIONS, requireManage } from './access';
import { issueDebitNote, type DebitNoteDeps } from './debit-notes';
import { parseInput } from './validate';

/**
 * Sends received goods back to the vendor: a debit note for the returned quantities (valued at the
 * bill's unit cost) and the stock movement out of the receipt's location, in one write. The stock
 * leaves through inventory's adjustment function, so the member also needs `inventory.adjust`.
 */
export class ReturnToVendorUseCase {
  constructor(private readonly deps: DebitNoteDeps) {}

  async execute(input: ReturnToVendorInput, ctx: ActorContext): AsyncResult<DebitNoteDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const adjust = requirePermission(ctx, PERMISSIONS.inventoryAdjust);
    if (!adjust.ok) return adjust;
    const parsed = parseInput(ReturnToVendorInputSchema, input);
    if (!parsed.ok) return parsed;
    return issueDebitNote(this.deps, ctx, orgId.value, {
      ...parsed.value,
      reason: 'return',
      lines: parsed.value.lines.map((l) => ({
        billLineId: l.billLineId,
        quantity: l.quantity,
        amount: null,
      })),
      returnGoods: true,
    });
  }
}
