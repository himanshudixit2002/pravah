import { Money, err, ok, type ActorContext, type AsyncResult, type Result } from '@pravah/kernel';
import { type SystemAccountKey } from '../domain/account';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { validateFixedAssetTerms, type FixedAsset } from '../domain/fixed-asset';
import { type AccountId, type BankAccountId } from '../domain/ids';
import { Journal } from '../domain/journal';
import { credit, debit } from '../domain/journal-line';
import { type PostJournalOptions } from '../domain/ports';
import {
  AddFixedAssetInputSchema,
  type AddFixedAssetInput,
  type FixedAssetDto,
} from '../contracts/assets';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toFixedAssetDto } from './dto';
import { loadLedgerContext, type LedgerContext } from './ledger-context';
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

export const FIXED_ASSET_SOURCE_TYPE = 'fixed_asset_purchase';

/**
 * Registers an asset with its depreciation terms (`ledger.post`, `accounting.advanced`). When paid
 * from a bank account the purchase posts Dr asset / Cr bank in the same transaction; otherwise the
 * vendor bill (asset line) already carried the cost.
 */
export class AddFixedAssetUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: AddFixedAssetInput, ctx: ActorContext): AsyncResult<FixedAssetDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.advanced);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AddFixedAssetInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const c = context.value;
    const cost = Money.fromJSON(p.cost);
    const salvage =
      p.salvage === undefined ? Money.zero(cost.currency.code) : Money.fromJSON(p.salvage);
    const rate = p.rateBasisPoints === null ? null : BigInt(p.rateBasisPoints);
    const purchaseDate = isoDate(p.purchaseDate);
    const terms = validateFixedAssetTerms({
      method: p.method,
      cost,
      salvage,
      lifeYears: p.lifeYears,
      startDate: purchaseDate,
      fyStartMonth: c.settings.fiscalYearStartMonth,
      rateBasisPoints: rate,
    });
    if (!terms.ok) return terms;
    const assetAccount = pick(c, p.assetAccountId, 'fixed_assets', 'asset');
    if (!assetAccount.ok) return assetAccount;
    const depreciationAccount = pick(c, p.depreciationAccountId, 'depreciation_expense', 'expense');
    if (!depreciationAccount.ok) return depreciationAccount;
    const accumulatedAccount = pick(c, p.accumulatedAccountId, 'accumulated_depreciation', 'asset');
    if (!accumulatedAccount.ok) return accumulatedAccount;
    const now = ctx.clock.now();
    const asset: FixedAsset = {
      id: this.deps.ids.next<'FixedAssetId'>(),
      organizationId: orgId.value,
      name: p.name,
      assetAccountId: assetAccount.value,
      depreciationAccountId: depreciationAccount.value,
      accumulatedAccountId: accumulatedAccount.value,
      cost,
      salvage,
      purchaseDate,
      method: p.method,
      lifeYears: p.lifeYears,
      rateBasisPoints: rate,
      status: 'active',
      disposedAt: null,
      disposalValue: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    let acquisitionJournal: Journal | null = null;
    let posting: PostJournalOptions | null = null;
    if (p.paidFromBankAccountId !== null) {
      const bank = c.bankAccounts.find((b) => b.id === (p.paidFromBankAccountId as BankAccountId));
      if (!bank)
        return err(
          AccountingErrors.BankAccountNotFound({ bankAccountId: p.paidFromBankAccountId }),
        );
      const journal = Journal.create({
        id: this.deps.ids.next<'JournalId'>(),
        organizationId: orgId.value,
        journalDate: purchaseDate,
        narration: `Purchase of ${p.name}`,
        lines: [debit(asset.assetAccountId, cost), credit(bank.accountId, cost)],
        currency: cost.currency.code,
        sourceType: FIXED_ASSET_SOURCE_TYPE,
        sourceId: asset.id,
        createdBy: ctx.actorId,
        createdAt: now,
      });
      if (!journal.ok) return journal;
      const resolved = await resolveOpenPeriod(
        this.deps,
        orgId.value,
        purchaseDate,
        c.settings.fiscalYearStartMonth,
        ctx,
      );
      if (!resolved.ok) return resolved;
      acquisitionJournal = journal.value;
      posting = resolved.value.options;
    }
    const created = await this.deps.fixedAssets.create({ asset, acquisitionJournal, posting });
    if (!created.ok) return created;
    if (acquisitionJournal !== null) await publishPosted(this.deps, acquisitionJournal, ctx);
    return ok(toFixedAssetDto(created.value));
  }
}

/** An explicit account of the right type, or the system account for the role. */
function pick(
  c: LedgerContext,
  explicit: string | null,
  fallback: SystemAccountKey,
  type: 'asset' | 'expense',
): Result<AccountId> {
  if (explicit === null) return c.mapping.require(fallback);
  const account = c.byId.get(explicit as AccountId);
  if (!account?.isActive) return err(AccountingErrors.AccountNotFound({ accountId: explicit }));
  if (account.type !== type)
    return err(
      AccountingErrors.FixedAssetInvalid({ field: fallback, reason: `expected ${type} account` }),
    );
  return ok(account.id);
}
