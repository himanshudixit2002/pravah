import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ProductPageDto } from '../../contracts/pages';
import { ProductPageInputSchema, type ProductPageInput } from '../../contracts/storefront';
import { MarketplaceErrors } from '../../domain/errors';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto, toPublicProductDto } from '../dto';
import { parseInput } from '../validate';

/** A published product of a listed business, by the two slugs in its URL. */
export class GetProductPublicQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'products'>) {}

  async execute(input: ProductPageInput, ctx: ActorContext): AsyncResult<ProductPageDto> {
    const parsed = parseInput(ProductPageInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.products.findBySlug(parsed.value.slug, parsed.value.productSlug);
    if (!found.ok) return found;
    if (found.value === null) {
      return err(
        MarketplaceErrors.ProductNotFound({
          slug: parsed.value.slug,
          productSlug: parsed.value.productSlug,
        }),
      );
    }
    const { business, product } = found.value;
    return ok({
      business: toBusinessCardDto(business, ctx.clock.now()),
      product: toPublicProductDto(product, business.slug),
    });
  }
}
