import { ok, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ExportGstr1InputSchema,
  type ExportGstr1Input,
  type Gstr1ExportDto,
} from '../contracts/gst-reports';
import { Gstin } from '../domain/gstin';
import { buildGstr1Summary } from '../domain/gstr1';
import { exportGstr1Json } from '../domain/gstr1-export';
import { TaxPeriod } from '../domain/tax-period';
import { type GstReportDeps } from './get-gstr1';
import { GST_EXPORT_PERMISSION, parseInput, requireReportAccess } from './support';

export interface ExportGstr1JsonDeps extends GstReportDeps {
  /** Business time zone for the DD-MM-YYYY document dates; defaults to IST. */
  readonly timeZone?: string | undefined;
}

/**
 * The GSTR-1 file for the GSTN offline tool; the caller passes the filer's GSTIN. Needs `report.export`
 * and read access to the ledger (`report.view` or `ledger.view`): RLS serves the ledger to viewers only,
 * so an export-only role would otherwise get a silently empty return.
 */
export class ExportGstr1JsonUseCase {
  constructor(private readonly deps: ExportGstr1JsonDeps) {}

  async execute(input: ExportGstr1Input, ctx: ActorContext): AsyncResult<Gstr1ExportDto> {
    const organization = requireReportAccess(ctx);
    if (!organization.ok) return organization;
    const allowed = requirePermission(ctx, GST_EXPORT_PERMISSION);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(ExportGstr1InputSchema, input);
    if (!parsed.ok) return parsed;
    const gstin = Gstin.create(parsed.value.gstin);
    if (!gstin.ok) return gstin;
    const period = TaxPeriod.create(parsed.value.period);
    if (!period.ok) return period;
    const entries = await this.deps.ledger.listByPeriod(organization.value, period.value);
    if (!entries.ok) return entries;
    const summary = buildGstr1Summary(period.value, entries.value);
    return ok(exportGstr1Json(summary, gstin.value.value, { timeZone: this.deps.timeZone }));
  }
}
