import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ValuationReportDto } from '../../contracts/dtos';
import {
  GetValuationReportInputSchema,
  type GetValuationReportInput,
} from '../../contracts/queries';
import { PERMISSIONS, requireAny, requireAt } from '../access';
import { type InventoryDeps } from '../deps';
import { toValuationReportDto } from '../dto';
import { ensureBasic } from '../entitlements';
import { parseInput } from '../validate';

/** Stock value per variant and location under the organization's valuation method. */
export class GetValuationReportQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock' | 'entitlements'>) {}

  async execute(
    input: GetValuationReportInput,
    ctx: ActorContext,
  ): AsyncResult<ValuationReportDto> {
    const parsed = parseInput(GetValuationReportInputSchema, input);
    if (!parsed.ok) return parsed;
    const { locationId } = parsed.value;
    const orgId =
      locationId === undefined
        ? requireAny(ctx, [PERMISSIONS.view])
        : requireAt(ctx, [PERMISSIONS.view], locationId);
    if (!orgId.ok) return orgId;
    const basic = await ensureBasic(this.deps.entitlements, orgId.value);
    if (!basic.ok) return basic;
    const report = await this.deps.stock.valuation(
      orgId.value,
      locationId === undefined ? null : asId<'BranchId'>(locationId),
      ctx.permissions === '*' ? null : ctx.branchIds,
    );
    return report.ok ? ok(toValuationReportDto(report.value)) : report;
  }
}
