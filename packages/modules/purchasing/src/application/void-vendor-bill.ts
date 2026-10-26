import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  VoidVendorBillInputSchema,
  type VendorBillDto,
  type VoidVendorBillInput,
} from '../contracts/bills';
import { voidBill } from '../domain/vendor-bill';
import { PERMISSIONS, checkVersion, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toVendorBillDto } from './dto';
import { loadBill } from './loaders';
import { parseInput } from './validate';

/**
 * Voids a draft, or a recorded bill nothing was paid or debited against. Financial records are never
 * deleted: the bill stays with its reason, its receipt quantities become billable again and a
 * recorded bill announces `VendorBillVoided` so its journal and GST ledger row are reversed.
 */
export class VoidVendorBillUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'bills'>) {}

  async execute(input: VoidVendorBillInput, ctx: ActorContext): AsyncResult<VendorBillDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(VoidVendorBillInputSchema, input);
    if (!parsed.ok) return parsed;
    const bill = await loadBill(this.deps, orgId.value, parsed.value.billId);
    if (!bill.ok) return bill;
    const fresh = checkVersion(bill.value.version, parsed.value.expectedVersion, 'vendor bill');
    if (!fresh.ok) return fresh;
    const now = ctx.clock.now();
    const voided = voidBill(bill.value, parsed.value.reason, now);
    if (!voided.ok) return voided;
    const saved = await this.deps.bills.void(voided.value, writeMeta(ctx));
    return saved.ok ? ok(toVendorBillDto(saved.value, now)) : saved;
  }
}
