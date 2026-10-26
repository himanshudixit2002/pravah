import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type IssueResultDto } from '../contracts/dtos';
import { IssueStockInputSchema, type IssueStockInput } from '../contracts/stock';
import { ISSUE_PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { optionalLocation } from './location';
import { toIssueResultDto } from './dto';
import { toOutflowLines } from './mappers';
import { metaFromContext } from './meta';
import { issueStock } from './stock-service';
import { parseInput } from './validate';

/**
 * Issues stock against an invoice, order or prize: availability (unless negative stock is
 * allowed), FEFO batches, cost by the organization's valuation method, movements and
 * `InventoryIssued` with the cost. Idempotent by reference. Sales issues inside its own SQL
 * function through `inventory_issue`; this use case serves direct callers (orders, prizes, tests).
 */
export class IssueStockUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids'>) {}

  async execute(input: IssueStockInput, ctx: ActorContext): AsyncResult<IssueResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(IssueStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reference, locationId, lines, allowNegative } = parsed.value;
    const orgId = requireAt(ctx, ISSUE_PERMISSIONS[reference.type], locationId);
    if (!orgId.ok) return orgId;
    const outcome = await issueStock(
      this.deps,
      {
        organizationId: orgId.value,
        locationId: optionalLocation(locationId),
        reference,
        lines: toOutflowLines(lines),
        allowNegative: allowNegative ?? null,
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toIssueResultDto(outcome.value)) : outcome;
  }
}
