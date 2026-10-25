import { CommonErrors, Money, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { disposalLines, disposeAsset } from '../domain/fixed-asset';
import { type AccountId, type BankAccountId, type FixedAssetId } from '../domain/ids';
import { Journal } from '../domain/journal';
import {
  DisposeFixedAssetInputSchema,
  type DisposeFixedAssetInput,
  type DisposeFixedAssetOutput,
} from '../contracts/assets';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toFixedAssetDto, toJournalDto } from './dto';
import { loadLedgerContext } from './ledger-context';
import { publishPosted, resolveOpenPeriod } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'fixedAssets'
  | 'periods'
  | 'publisher'
  | 'ids'
  | 'entitlements'
>;

export const FIXED_ASSET_DISPOSAL_SOURCE_TYPE = 'fixed_asset_disposal';

/**
 * Sells or scraps an asset (`ledger.post`, `accounting.advanced`): Dr proceeds and accumulated
 * depreciation, Cr the asset at cost, and the difference to Profit / Loss on Sale of Assets. Run
 * depreciation up to the disposal month first; the entry uses what has been recorded.
 */
export class DisposeFixedAssetUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: DisposeFixedAssetInput,
    ctx: ActorContext,
  ): AsyncResult<DisposeFixedAssetOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.advanced);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DisposeFixedAssetInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const found = await this.deps.fixedAssets.findById(orgId.value, p.assetId as FixedAssetId);
    if (!found.ok) return found;
    const asset = found.value;
    if (asset === null) return err(AccountingErrors.FixedAssetNotFound({ assetId: p.assetId }));
    if (p.expectedVersion !== undefined && p.expectedVersion !== asset.version)
      return err(
        CommonErrors.Conflict({
          record: 'fixed_asset',
          actual: asset.version,
          expected: p.expectedVersion,
        }),
      );
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const gainLoss = context.value.mapping.require('asset_disposal');
    if (!gainLoss.ok) return gainLoss;
    const proceeds =
      p.proceeds === null ? Money.zero(asset.cost.currency.code) : Money.fromJSON(p.proceeds);
    let proceedsAccountId: AccountId | null = null;
    if (p.proceedsBankAccountId !== null) {
      const bank = context.value.bankAccounts.find(
        (b) => b.id === (p.proceedsBankAccountId as BankAccountId),
      );
      if (!bank)
        return err(
          AccountingErrors.BankAccountNotFound({ bankAccountId: p.proceedsBankAccountId }),
        );
      proceedsAccountId = bank.accountId;
    }
    const disposedAt = isoDate(p.disposedAt);
    const disposed = disposeAsset(asset, { at: disposedAt, value: proceeds, now: ctx.clock.now() });
    if (!disposed.ok) return disposed;
    const entries = await this.deps.fixedAssets.listDepreciationEntries(orgId.value, asset.id);
    if (!entries.ok) return entries;
    const accumulated = Money.sum(
      entries.value.map((e) => e.amount),
      asset.cost.currency.code,
    );
    const lines = disposalLines({
      asset,
      accumulated,
      proceeds,
      proceedsAccountId,
      gainLossAccountId: gainLoss.value,
    });
    if (!lines.ok) return lines;
    const journal = Journal.create({
      id: this.deps.ids.next<'JournalId'>(),
      organizationId: orgId.value,
      journalDate: disposedAt,
      narration: `Disposal of ${asset.name}`,
      lines: lines.value,
      currency: asset.cost.currency.code,
      sourceType: FIXED_ASSET_DISPOSAL_SOURCE_TYPE,
      sourceId: asset.id,
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!journal.ok) return journal;
    const resolved = await resolveOpenPeriod(
      this.deps,
      orgId.value,
      disposedAt,
      context.value.settings.fiscalYearStartMonth,
      ctx,
    );
    if (!resolved.ok) return resolved;
    const saved = await this.deps.fixedAssets.dispose({
      asset: disposed.value,
      journal: journal.value,
      posting: resolved.value.options,
    });
    if (!saved.ok) return saved;
    await publishPosted(this.deps, saved.value.journal, ctx);
    return ok({
      asset: toFixedAssetDto(saved.value.asset),
      journal: toJournalDto(saved.value.journal),
    });
  }
}
