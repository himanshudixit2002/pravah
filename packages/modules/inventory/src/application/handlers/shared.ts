import { asId, type BranchId, type OrganizationId } from '@pravah/kernel';
import { type ItemRef } from '../../domain/operations';

export function orgOf(id: string): OrganizationId {
  return asId<'OrganizationId'>(id);
}

export function locationOf(id: string | null): BranchId | null {
  return id === null ? null : asId<'BranchId'>(id);
}

/** Payload lines name a variant when they can, else the product (its default variant). */
export function itemOf(line: {
  productId: string | null;
  variantId: string | null;
}): ItemRef | null {
  if (line.variantId !== null)
    return { variantId: asId<'VariantId'>(line.variantId), productId: null };
  if (line.productId !== null)
    return { variantId: null, productId: asId<'ProductId'>(line.productId) };
  return null;
}
