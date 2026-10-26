import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type EmptyInput } from '../../contracts/common';
import { type StorefrontDto } from '../../contracts/storefront';
import { Storefront } from '../../domain/storefront';
import { readPlanFlags } from '../access';
import { type MarketplaceDeps } from '../deps';
import { toStorefrontDto } from '../dto';

/** The storefront editor's data for the organization in context (any member may read it). */
export class GetStorefrontQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'storefronts' | 'entitlements'>) {}

  async execute(_input: EmptyInput, ctx: ActorContext): AsyncResult<StorefrontDto> {
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const found = await this.deps.storefronts.find(org.value);
    if (!found.ok) return found;
    const storefront = found.value ?? Storefront.initial(org.value, ctx.clock.now());
    const plan = await readPlanFlags(this.deps.entitlements, org.value);
    return ok(toStorefrontDto(storefront.props, plan));
  }
}
