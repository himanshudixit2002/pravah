import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { isoDate, toIsoDate, type IsoDate } from '../domain/dates';
import { depreciationSourceId, scheduleFor, type FixedAsset } from '../domain/fixed-asset';
import { type FixedAssetId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { credit, debit } from '../domain/journal-line';
import {
  RunDepreciationInputSchema,
  type RunDepreciationInput,
  type RunDepreciationOutput,
} from '../contracts/assets';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { publishPosted, resolveOpenPeriod } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'fixedAssets' | 'settings' | 'periods' | 'publisher' | 'ids' | 'entitlements'
>;

/**
 * Monthly job (service role per organisation, or a member with `ledger.post`;
 * `accounting.advanced`): posts every schedule month that has ended by `asOf` and is not yet
 * recorded, Dr Depreciation / Cr Accumulated Depreciation, one journal per asset-month with an
 * idempotent source id. Months in locked periods are skipped and reported; a later run catches up.
 */
export class RunDepreciationUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: RunDepreciationInput,
    ctx: ActorContext,
  ): AsyncResult<RunDepreciationOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.advanced);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RunDepreciationInputSchema, input);
    if (!parsed.ok) return parsed;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const asOf =
      parsed.value.asOf === undefined
        ? toIsoDate(ctx.clock.now(), settings.value.timeZone)
        : isoDate(parsed.value.asOf);
    const assets = await this.deps.fixedAssets.list(orgId.value, { status: 'active' });
    if (!assets.ok) return assets;
    const posted: RunDepreciationOutput['posted'] = [];
    let skipped = 0;
    for (const asset of assets.value) {
      if (parsed.value.assetId !== undefined && asset.id !== (parsed.value.assetId as FixedAssetId))
        continue;
      const result = await this.runAsset(
        orgId.value,
        asset,
        asOf,
        settings.value.fiscalYearStartMonth,
        ctx,
      );
      if (!result.ok) {
        skipped += 1;
        ctx.logger.warn('depreciation skipped', { assetId: asset.id, code: result.error.code });
        continue;
      }
      posted.push(...result.value.posted);
      skipped += result.value.skipped;
    }
    return ok({ posted, skipped });
  }

  private async runAsset(
    orgId: OrganizationId,
    asset: FixedAsset,
    asOf: IsoDate,
    fyStartMonth: number,
    ctx: ActorContext,
  ): AsyncResult<RunDepreciationOutput> {
    const recorded = await this.deps.fixedAssets.listDepreciationEntries(orgId, asset.id);
    if (!recorded.ok) return recorded;
    const done = new Set(recorded.value.map((e) => e.periodStart));
    const posted: RunDepreciationOutput['posted'] = [];
    let skipped = 0;
    for (const entry of scheduleFor(asset, fyStartMonth)) {
      if (entry.periodEnd > asOf) break;
      if (done.has(entry.periodStart) || entry.depreciation.isZero()) continue;
      const journal = Journal.create({
        id: this.deps.ids.next<'JournalId'>(),
        organizationId: orgId,
        journalDate: entry.periodEnd,
        narration: `Depreciation of ${asset.name} for ${entry.periodStart.slice(0, 7)}`,
        lines: [
          debit(asset.depreciationAccountId, entry.depreciation),
          credit(asset.accumulatedAccountId, entry.depreciation),
        ],
        currency: asset.cost.currency.code,
        sourceType: JOURNAL_SOURCE_TYPES.depreciation,
        sourceId: depreciationSourceId(asset.id, entry.periodStart),
        createdBy: ctx.actorId,
        createdAt: ctx.clock.now(),
      });
      if (!journal.ok) return journal;
      const resolved = await resolveOpenPeriod(
        this.deps,
        orgId,
        entry.periodEnd,
        fyStartMonth,
        ctx,
      );
      if (!resolved.ok) {
        skipped += 1;
        continue;
      }
      const saved = await this.deps.fixedAssets.recordDepreciation({
        asset,
        periodId: resolved.value.period.id,
        amount: entry.depreciation,
        journal: journal.value,
        posting: resolved.value.options,
      });
      if (!saved.ok) return saved;
      await publishPosted(this.deps, saved.value.journal, ctx);
      posted.push({
        assetId: asset.id,
        periodStart: entry.periodStart,
        journal: toJournalDto(saved.value.journal),
      });
    }
    return ok({ posted, skipped });
  }
}
