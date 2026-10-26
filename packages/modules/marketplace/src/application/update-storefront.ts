import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  UpdateStorefrontInputSchema,
  type StorefrontDto,
  type UpdateStorefrontInput,
} from '../contracts/storefront';
import { Storefront } from '../domain/storefront';
import { DEFAULT_THEME_PRESET } from '../domain/types';
import { PERMISSIONS, checkVersion, readPlanFlags, requireMemberPermission } from './access';
import { type MarketplaceDeps } from './deps';
import { toStorefrontDto } from './dto';
import { storefrontPatchFromInput } from './mappers';
import { parseInput } from './validate';

/**
 * Edits the public storefront (`storefront.manage`). Choosing a preset other than the free default
 * needs `marketplace.custom_theme`; priority placement is read from the plan, never from the input.
 * The save refreshes the directory row in the same unit of work.
 */
export class UpdateStorefrontUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'storefronts' | 'entitlements'>) {}

  async execute(input: UpdateStorefrontInput, ctx: ActorContext): AsyncResult<StorefrontDto> {
    const org = requireMemberPermission(ctx, PERMISSIONS.storefrontManage);
    if (!org.ok) return org;
    const parsed = parseInput(UpdateStorefrontInputSchema, input);
    if (!parsed.ok) return parsed;
    const { expectedVersion, ...rest } = parsed.value;
    const patch = storefrontPatchFromInput(rest);
    if (!patch.ok) return patch;
    const found = await this.deps.storefronts.find(org.value);
    if (!found.ok) return found;
    const storefront = found.value ?? Storefront.initial(org.value, ctx.clock.now());
    const version = checkVersion(storefront.version, expectedVersion, 'storefront');
    if (!version.ok) return version;
    const plan = await readPlanFlags(this.deps.entitlements, org.value);
    if (
      patch.value.themePreset !== undefined &&
      patch.value.themePreset !== DEFAULT_THEME_PRESET &&
      !plan.customTheme
    ) {
      return err(CommonErrors.FeatureNotInPlan({ feature: 'marketplace.custom_theme' }));
    }
    const updated = storefront.update(patch.value, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.deps.storefronts.save(storefront, expectedVersion, plan);
    if (!saved.ok) return saved;
    return ok(toStorefrontDto(saved.value.props, plan));
  }
}
