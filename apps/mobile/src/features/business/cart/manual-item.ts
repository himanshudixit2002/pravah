import { type Money, type Quantity } from '@pravah/kernel';
import { parseQuantity } from '../data/format';
import { manualCartItem } from './catalog-item';
import { type CartItem } from './cart';

export interface ManualItemForm {
  readonly name: string;
  readonly price: Money | null;
  readonly quantity: string;
  readonly taxRateBasisPoints: number;
  readonly priceIncludesTax: boolean;
}

export type ManualItemProblem =
  'nameRequired' | 'nameTooLong' | 'priceRequired' | 'quantityInvalid';

export type ManualItemCheck =
  | { readonly ok: true; readonly item: CartItem; readonly quantity: Quantity }
  | { readonly ok: false; readonly problems: readonly ManualItemProblem[] };

/** The sales module's limit on a line description. */
export const MANUAL_NAME_MAX_LENGTH = 200;

/** Every problem at once, so the form marks all of them in one pass. */
export function checkManualItem(form: ManualItemForm): ManualItemCheck {
  const problems: ManualItemProblem[] = [];
  const name = form.name.trim();
  if (name.length === 0) problems.push('nameRequired');
  if (name.length > MANUAL_NAME_MAX_LENGTH) problems.push('nameTooLong');
  if (form.price === null || form.price.isNegative()) problems.push('priceRequired');
  const quantity = parseQuantity(form.quantity, 'pcs');
  if (quantity === null) problems.push('quantityInvalid');
  if (problems.length > 0 || form.price === null || quantity === null) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    item: manualCartItem({
      name,
      unitPrice: form.price,
      taxRateBasisPoints: form.taxRateBasisPoints,
      priceIncludesTax: form.priceIncludesTax,
    }),
    quantity,
  };
}
