import {
  ensureFeature,
  err,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { scheduleFor } from '../../domain/fixed-asset';
import { type FixedAssetId } from '../../domain/ids';
import {
  FixedAssetIdInputSchema,
  type DepreciationScheduleDto,
  type FixedAssetDto,
  type FixedAssetIdInput,
} from '../../contracts/assets';
import { EmptyInputSchema, type EmptyInput } from '../../contracts/common';
import { FEATURES, requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toFixedAssetDto, toScheduleEntryDto } from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<AccountingDeps, 'fixedAssets' | 'settings' | 'entitlements'>;

/** `ledger.view` on an organisation whose plan includes the fixed-asset register. */
async function registerAccess(deps: Deps, ctx: ActorContext): AsyncResult<OrganizationId> {
  const allowed = requireView(ctx);
  if (!allowed.ok) return allowed;
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  const entitled = await ensureFeature(deps.entitlements, orgId.value, FEATURES.advanced);
  if (!entitled.ok) return entitled;
  return orgId;
}

/** The fixed-asset register (`accounting.advanced`). */
export class ListFixedAssetsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<readonly FixedAssetDto[]> {
    const orgId = await registerAccess(this.deps, ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const assets = await this.deps.fixedAssets.list(orgId.value);
    if (!assets.ok) return assets;
    return ok(assets.value.map(toFixedAssetDto));
  }
}

/** The full month-by-month schedule of one asset, with the journal id of each posted month. */
export class GetDepreciationScheduleQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: FixedAssetIdInput, ctx: ActorContext): AsyncResult<DepreciationScheduleDto> {
    const orgId = await registerAccess(this.deps, ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(FixedAssetIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const asset = await this.deps.fixedAssets.findById(
      orgId.value,
      parsed.value.assetId as FixedAssetId,
    );
    if (!asset.ok) return asset;
    if (asset.value === null)
      return err(AccountingErrors.FixedAssetNotFound({ assetId: parsed.value.assetId }));
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const entries = await this.deps.fixedAssets.listDepreciationEntries(
      orgId.value,
      asset.value.id,
    );
    if (!entries.ok) return entries;
    const posted = new Map(entries.value.map((e) => [e.periodStart, e.journalId]));
    return ok({
      asset: toFixedAssetDto(asset.value),
      schedule: scheduleFor(asset.value, settings.value.fiscalYearStartMonth).map((e) =>
        toScheduleEntryDto(e, posted.get(e.periodStart) ?? null),
      ),
    });
  }
}
