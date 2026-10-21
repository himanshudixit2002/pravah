import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { toVariantDrafts } from './mappers';
import { parseInput } from './validate';
import {
  SetVariantsInputSchema,
  type ProductDto,
  type SetVariantsInput,
} from '../contracts/product';

/**
 * Replaces the option axes and variant list. Variants carrying their id keep it; the ones left
 * out are retired (documents still reference them), never deleted.
 */
export class SetVariantsUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'ids'>) {}

  async execute(input: SetVariantsInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(SetVariantsInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const product = loaded.value;
    const version = requireVersion(product, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const drafts = toVariantDrafts(parsed.value.variants, product.snapshot().unit);
    if (!drafts.ok) return drafts;
    const set = product.setVariants(
      {
        hasVariants: parsed.value.hasVariants,
        optionAxes: parsed.value.optionAxes,
        variants: drafts.value,
        newVariantId: () => this.deps.ids.next(),
      },
      mutationMeta(ctx, this.deps.ids),
    );
    if (!set.ok) return set;
    const saved = await this.deps.products.save(product, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
