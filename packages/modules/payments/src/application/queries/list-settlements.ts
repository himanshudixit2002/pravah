import {
  asId,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type SettlementPageDto } from '../../contracts/dtos';
import { ListSettlementsInputSchema } from '../../contracts/inputs';
import { requireOperator, requirePaymentViewer } from '../access';
import { parseInput, type PaymentsDeps } from '../deps';
import { toPageDto, toSettlementDto } from '../dto';

/** Payouts: an organization's own (connected accounts), or the platform account's (admins only). */
export class ListSettlementsQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<SettlementPageDto> {
    const input = parseInput(ListSettlementsInputSchema, raw);
    if (!input.ok) return input;
    const organizationId =
      input.value.organizationId === null
        ? null
        : asId<'OrganizationId'>(input.value.organizationId);
    const allowed =
      organizationId === null ? requireOperator(ctx) : requirePaymentViewer(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const page = await this.deps.settlements.list({
      organizationId,
      page: normalizePageRequest(input.value),
    });
    return page.ok ? ok(toPageDto(page.value, toSettlementDto)) : page;
  }
}
