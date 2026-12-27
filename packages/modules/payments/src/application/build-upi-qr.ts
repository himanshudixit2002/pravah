import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type UpiQrDto } from '../contracts/dtos';
import { BuildUpiQrInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { buildUpiIntent } from '../domain/upi';
import { requirePaymentViewer } from './access';
import { moneyFromInput, parseInput, type PaymentsDeps } from './deps';
import { moneyDto } from './dto';

/**
 * A static UPI intent for the organization's own VPA (`upi://pay?...`), for a counter QR or an
 * invoice. Money paid this way lands in the business's bank account directly, so staff record it as
 * an ordinary payment; the QR image itself is drawn by the app.
 */
export class BuildUpiQrUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<UpiQrDto> {
    const input = parseInput(BuildUpiQrInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requirePaymentViewer(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const account = await this.deps.accounts.find(organizationId);
    if (!account.ok) return account;
    const vpa = account.value?.upiVpa ?? null;
    if (vpa === null) return err(PaymentErrors.UpiVpaMissing({ organizationId }));
    const amount = input.value.amount ? moneyFromInput(input.value.amount) : ok(null);
    if (!amount.ok) return amount;
    const payeeName = account.value?.payeeName ?? this.deps.config.checkoutName;
    const intent = buildUpiIntent({
      vpa,
      payeeName,
      amount: amount.value,
      note: input.value.note ?? null,
      reference: input.value.reference ?? null,
    });
    if (!intent.ok) return intent;
    return ok({
      intent: intent.value,
      payeeVpa: vpa,
      payeeName,
      amount: amount.value === null ? null : moneyDto(amount.value),
    });
  }
}
