import { ok, type ActorContext, type AsyncResult, type BranchId } from '@pravah/kernel';
import { type AccountId } from '../../domain/ids';
import { PURCHASING_SOURCE_TYPES, SALES_SOURCE_TYPES } from '../../domain/posting-rules';
import { buildRegister } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type RegisterDto,
  type ReportRangeInput,
} from '../../contracts/reports';
import { FEATURES } from '../access';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { range, reportContext, type ReportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

const TAX_KEYS = [
  'gst_output_cgst',
  'gst_output_sgst',
  'gst_output_igst',
  'gst_output_cess',
  'vat_output',
  'gst_input',
] as const;

async function register(
  deps: Deps,
  kind: 'sales' | 'purchase',
  input: ReportRangeInput,
  ctx: ActorContext,
): AsyncResult<RegisterDto> {
  const parsed = parseInput(ReportRangeInputSchema, input);
  if (!parsed.ok) return parsed;
  const c = await reportContext(deps, ctx, FEATURES.full);
  if (!c.ok) return c;
  const control = c.value.mapping.require(kind === 'sales' ? 'ar' : 'ap');
  if (!control.ok) return control;
  const r = range(parsed.value);
  const sourceTypes =
    kind === 'sales'
      ? [SALES_SOURCE_TYPES.invoice, SALES_SOURCE_TYPES.creditNote]
      : [PURCHASING_SOURCE_TYPES.bill];
  const entries = await deps.reports.ledgerEntries(c.value.organizationId, {
    from: r.from,
    to: r.to,
    branchId: parsed.value.branchId as BranchId | null,
    sourceTypes,
  });
  if (!entries.ok) return entries;
  const built = buildRegister(
    entries.value,
    control.value,
    taxAccounts(c.value),
    kind === 'sales' ? 'receivable' : 'payable',
    c.value.currency,
  );
  return ok({
    kind,
    from: r.from,
    to: r.to,
    rows: built.rows.map((row) => ({
      ...row,
      taxable: toMoneyDto(row.taxable),
      tax: toMoneyDto(row.tax),
      total: toMoneyDto(row.total),
    })),
    taxable: toMoneyDto(built.taxable),
    tax: toMoneyDto(built.tax),
    total: toMoneyDto(built.total),
  });
}

function taxAccounts(c: ReportContext): ReadonlySet<AccountId> {
  const ids = new Set<AccountId>();
  for (const key of TAX_KEYS) {
    const id = c.mapping.get(key);
    if (id !== null) ids.add(id);
  }
  return ids;
}

/**
 * GST register (`accounting.full`): invoices and credit notes of the period with taxable value, tax
 * and total per document, each linking to its journal and source document. Voided invoices are
 * listed with `isReversed` and left out of the totals.
 */
export class GetSalesRegisterQuery {
  constructor(private readonly deps: Deps) {}

  execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<RegisterDto> {
    return register(this.deps, 'sales', input, ctx);
  }
}

/** Vendor bills of the period, the input side of the GST registers (`accounting.full`). */
export class GetPurchaseRegisterQuery {
  constructor(private readonly deps: Deps) {}

  execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<RegisterDto> {
    return register(this.deps, 'purchase', input, ctx);
  }
}
