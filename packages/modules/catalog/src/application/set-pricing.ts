import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { toPricing } from './mappers';
import { parseInput } from './validate';
import { SetPricingInputSchema, type ProductDto, type SetPricingInput } from '../contracts/product';
import { type PricingEntry } from '../domain/product';

/** Reprices one or more active variants (MRP, selling, cost and wholesale tiers). */
export class SetPricingUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'ids'>) {}

  async execute(input: SetPricingInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(SetPricingInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const product = loaded.value;
    const version = requireVersion(product, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const entries: PricingEntry[] = [];
    for (const entry of parsed.value.entries) {
      const pricing = toPricing(entry.pricing);
      if (!pricing.ok) return pricing;
      entries.push({ variantId: asId(entry.variantId), pricing: pricing.value });
    }
    const priced = product.setPricing(entries, mutationMeta(ctx, this.deps.ids));
    if (!priced.ok) return priced;
    const saved = await this.deps.products.save(product, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
