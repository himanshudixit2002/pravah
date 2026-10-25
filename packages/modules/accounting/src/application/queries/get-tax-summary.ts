import { ok, type ActorContext, type AsyncResult, type BranchId } from '@pravah/kernel';
import { type SystemAccountKey } from '../../domain/account';
import { type AccountMapping } from '../../domain/account-mapping';
import { type AccountId } from '../../domain/ids';
import { buildTaxSummary, type TaxAccounts } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type ReportRangeInput,
  type TaxSummaryDto,
} from '../../contracts/reports';
import { FEATURES } from '../access';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { range, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

const OUTPUT_KEYS: readonly SystemAccountKey[] = [
  'gst_output_cgst',
  'gst_output_sgst',
  'gst_output_igst',
  'gst_output_cess',
  'vat_output',
];
const INPUT_KEYS: readonly SystemAccountKey[] = ['gst_input'];

function idsOf(mapping: AccountMapping, keys: readonly SystemAccountKey[]): Set<AccountId> {
  const ids = new Set<AccountId>();
  for (const key of keys) {
    const id = mapping.get(key);
    if (id !== null) ids.add(id);
  }
  return ids;
}

/**
 * Tax summary from the books (`ledger.view`, `accounting.full`): output tax and input credit by
 * type and rate for a period, and the net payable. Every row drills into the tax accounts' ledger.
 */
export class GetTaxSummaryQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<TaxSummaryDto> {
    const parsed = parseInput(ReportRangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx, FEATURES.full);
    if (!c.ok) return c;
    const accounts: TaxAccounts = {
      output: idsOf(c.value.mapping, OUTPUT_KEYS),
      input: idsOf(c.value.mapping, INPUT_KEYS),
    };
    const r = range(parsed.value);
    const entries = await this.deps.reports.ledgerEntries(c.value.organizationId, {
      accountIds: [...accounts.output, ...accounts.input],
      from: r.from,
      to: r.to,
      branchId: parsed.value.branchId as BranchId | null,
      includeClosing: parsed.value.includeClosing,
    });
    if (!entries.ok) return entries;
    const summary = buildTaxSummary(entries.value, accounts, c.value.currency);
    return ok({
      from: r.from,
      to: r.to,
      rows: summary.rows.map((row) => ({
        direction: row.direction,
        taxType: row.taxType,
        rateBasisPoints: row.rateBasisPoints === null ? null : row.rateBasisPoints.toString(),
        amount: toMoneyDto(row.amount),
      })),
      output: toMoneyDto(summary.output),
      input: toMoneyDto(summary.input),
      netPayable: toMoneyDto(summary.netPayable),
    });
  }
}
