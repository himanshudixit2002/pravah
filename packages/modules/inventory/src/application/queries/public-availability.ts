import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type AvailabilityDto } from '../../contracts/dtos';
import {
  PublicAvailabilityInputSchema,
  type PublicAvailabilityInput,
} from '../../contracts/queries';
import { type InventoryDeps } from '../deps';
import { toAvailabilityDto } from '../dto';
import { parseInput } from '../validate';

/**
 * For anyone (marketplace storefronts): whether each listed variant of an active business can be
 * bought. Never quantities, never unlisted products.
 */
export class GetPublicAvailabilityQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock'>) {}

  async execute(input: PublicAvailabilityInput): AsyncResult<AvailabilityDto[]> {
    const parsed = parseInput(PublicAvailabilityInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.stock.publicAvailability(
      asId<'OrganizationId'>(parsed.value.organizationId),
      parsed.value.variantIds.map((id) => asId<'VariantId'>(id)),
    );
    return found.ok ? ok(found.value.map(toAvailabilityDto)) : found;
  }
}
