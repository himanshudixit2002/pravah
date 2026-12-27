import {
  asId,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type MismatchPageDto, type ReconciliationRunPageDto } from '../../contracts/dtos';
import {
  ListMismatchesInputSchema,
  ListReconciliationRunsInputSchema,
} from '../../contracts/inputs';
import { requireOperator } from '../access';
import { parseInput, type PaymentsDeps } from '../deps';
import { toMismatchDto, toPageDto, toRunDto } from '../dto';

/** Reconciliation mismatches (platform admins and the service role), newest first. */
export class ListMismatchesQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<MismatchPageDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(ListMismatchesInputSchema, raw ?? {});
    if (!input.ok) return input;
    const page = await this.deps.reconciliation.listMismatches({
      runId: input.value.runId ? asId<'ReconciliationRunId'>(input.value.runId) : undefined,
      organizationId: input.value.organizationId
        ? asId<'OrganizationId'>(input.value.organizationId)
        : undefined,
      kind: input.value.kind,
      page: normalizePageRequest(input.value),
    });
    return page.ok ? ok(toPageDto(page.value, toMismatchDto)) : page;
  }
}

/** Reconciliation runs, newest day first. */
export class ListReconciliationRunsQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<ReconciliationRunPageDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(ListReconciliationRunsInputSchema, raw ?? {});
    if (!input.ok) return input;
    const page = await this.deps.reconciliation.listRuns({
      provider: input.value.provider,
      page: normalizePageRequest(input.value),
    });
    return page.ok ? ok(toPageDto(page.value, toRunDto)) : page;
  }
}
