import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PaymentDto } from '../contracts/dtos';
import { RecordAdvanceInputSchema, type RecordAdvanceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadBuyer } from './document-builder';
import { toPaymentDto } from './dto';
import { moneyIn, orNull, parseInput, writeMeta } from './support';

/**
 * Records money received from a customer before any invoice (an advance). It is held against the
 * customer and later allocated to invoices; the ledger books it on allocation (ADR-0071).
 */
export class RecordAdvanceUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'payments' | 'customers' | 'settings' | 'ids'>) {}

  async execute(input: RecordAdvanceInput, ctx: ActorContext): AsyncResult<PaymentDto> {
    const orgId = requireMember(ctx, PERMISSIONS.payment);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordAdvanceInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const buyer = await loadBuyer(this.deps, orgId.value, parsed.value.customerId);
    if (!buyer.ok) return buyer;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const amount = moneyIn(parsed.value.amount, settings.value.currency);
    if (!amount.ok) return amount;
    const recorded = await this.deps.payments.recordAdvance(
      {
        id: asId<'PaymentRecordId'>(this.deps.ids.next()),
        organizationId: orgId.value,
        customerId: asId<'CustomerId'>(parsed.value.customerId),
        branchId: parsed.value.branchId ? asId<'BranchId'>(parsed.value.branchId) : null,
        method: parsed.value.method,
        amount: amount.value,
        reference: orNull(parsed.value.reference),
        bankAccountId: orNull(parsed.value.bankAccountId),
        receivedAt: parsed.value.receivedAt ? new Date(parsed.value.receivedAt) : ctx.clock.now(),
        idempotencyKey: orNull(parsed.value.idempotencyKey),
        notes: orNull(parsed.value.notes),
      },
      writeMeta(ctx),
    );
    return recorded.ok ? ok(toPaymentDto(recorded.value.payment)) : recorded;
  }
}
