import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toProductDto } from '../dto';
import { parseInput } from '../validate';
import { type ProductDto } from '../../contracts/product';
import { GetProductInputSchema, type GetProductInput } from '../../contracts/queries';

export class GetProductQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'products'>) {}

  async execute(input: GetProductInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(GetProductInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    return ok(toProductDto(loaded.value));
  }
}
