import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { parseImportedSales, type ImportedSaleProps } from '../../domain/imported-sale';
import { PERMISSIONS } from '../../domain/types';
import { ImportSalesCsvInputSchema, type ImportSalesCsvInput, type ImportSalesResultDto } from '../../contracts/claims';
import { metaOf, requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * Imports sales from other billing software (`invoice_number,amount,date[,customer_phone]`) so uploaded-
 * invoice claims can be auto-matched: preview with `dryRun`, then commit. Rows dedupe on the sales
 * fingerprint; after the import, pending low-risk external claims with a matching fingerprint are
 * auto-matched (`ClaimApproved`, then rewards).
 */
export class ImportSalesCsvUseCase {
  constructor(
    private readonly deps: Pick<RewardsDeps, 'importedSales' | 'claims' | 'fingerprints' | 'ids' | 'config'>,
  ) {}

  async execute(input: ImportSalesCsvInput, ctx: ActorContext): AsyncResult<ImportSalesResultDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.claimReview, PERMISSIONS.campaignManage]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ImportSalesCsvInputSchema, input);
    if (!parsed.ok) return parsed;
    const { rows, errors } = parseImportedSales(parsed.value.csv, this.deps.config.currency);
    const base = { validRows: rows.length, errors: errors.map((e) => ({ ...e })) };
    if (parsed.value.dryRun) return ok({ dryRun: true, inserted: 0, duplicates: 0, matchedClaimIds: [], ...base });
    const now = ctx.clock.now();
    const sales: ImportedSaleProps[] = [];
    for (const row of rows) {
      sales.push({
        id: this.deps.ids.next<'ImportedSaleId'>(),
        organizationId: orgId.value,
        invoiceNumber: row.invoiceNumber,
        amount: row.amount,
        soldOn: row.soldOn,
        customerPhone: row.customerPhone,
        fingerprint: await this.deps.fingerprints.fingerprint({
          organizationId: orgId.value,
          invoiceNumber: row.invoiceNumber,
          grandTotal: row.amount,
          issuedOn: row.soldOn,
        }),
        matchedClaimId: null,
        createdAt: now,
      });
    }
    const meta = metaOf(ctx);
    const stored = await this.deps.importedSales.upsert(sales, meta);
    if (!stored.ok) return stored;
    const matchable = await this.deps.claims.matchableAgainstImports(orgId.value);
    if (!matchable.ok) return matchable;
    const matchedClaimIds: string[] = [];
    for (const { claim, importedSaleId } of matchable.value) {
      const decided = await this.deps.claims.decide(
        orgId.value,
        claim.id,
        { decision: 'auto_match', importedSaleId },
        claim.version,
        meta,
      );
      if (decided.ok) matchedClaimIds.push(decided.value.id);
      else ctx.logger.warn('rewards.auto_match_failed', { claimId: claim.id, code: decided.error.code });
    }
    return ok({ dryRun: false, inserted: stored.value.inserted, duplicates: stored.value.duplicates, matchedClaimIds, ...base });
  }
}
