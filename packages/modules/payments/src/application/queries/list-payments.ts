import {
  asId,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PaymentPageDto } from '../../contracts/dtos';
import { ListPaymentsInputSchema } from '../../contracts/inputs';
import { requirePaymentViewer } from '../access';
import { parseInput, type PaymentsDeps } from '../deps';
import { toPageDto, toPaymentDto } from '../dto';

/** An organization's payments, newest first, filtered and keyset-paged on `(created_at, id)`. */
export class ListPaymentsQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentPageDto> {
    const input = parseInput(ListPaymentsInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requirePaymentViewer(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const page = await this.deps.payments.list({
      organizationId,
      status: input.value.status,
      flow: input.value.flow,
      referenceType: input.value.referenceType,
      referenceId: input.value.referenceId,
      customerId: input.value.customerId ? asId<'CustomerId'>(input.value.customerId) : undefined,
      page: normalizePageRequest(input.value),
    });
    return page.ok ? ok(toPageDto(page.value, toPaymentDto)) : page;
  }
}
