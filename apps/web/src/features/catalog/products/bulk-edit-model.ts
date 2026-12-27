import type { BulkEditInput } from '@pravah/catalog';
import { z } from 'zod';

/**
 * The bulk edit form: every change is optional ("keep" leaves a field as it is), and at least one
 * must be chosen. `toBulkRequest` turns it into the catalog's `BulkEditPatch` plus the separate
 * marketplace switch (publishing runs per product).
 */
export const KEEP = 'keep';
export const NO_CATEGORY = 'none';

const BulkEditFields = z.object({
    priceField: z.enum(['selling', 'mrp', 'cost']),
    /** Signed percentage: 10 raises by a tenth, -5 lowers by a twentieth. */
    percent: z.number().min(-99.99).max(1000).nullable(),
    rounding: z.enum(['none', 'rupee']),
    taxRate: z.string(),
    category: z.string(),
    addTags: z.array(z.string()).max(30),
    removeTags: z.array(z.string()).max(30),
    status: z.enum([KEEP, 'active', 'draft']),
    marketplace: z.enum([KEEP, 'publish', 'unpublish']),
});

export type BulkEditFormValues = z.input<typeof BulkEditFields>;

export const EMPTY_BULK_FORM: BulkEditFormValues = {
  priceField: 'selling',
  percent: null,
  rounding: 'none',
  taxRate: KEEP,
  category: KEEP,
  addTags: [],
  removeTags: [],
  status: KEEP,
  marketplace: KEEP,
};

export interface BulkRequest {
  readonly patch: BulkEditInput['patch'];
  readonly marketplace?: 'publish' | 'unpublish' | undefined;
}

/** Two decimals at most, as the exact decimal string the catalog parses ("12.5", "-5"). */
function percentText(percent: number): string {
  return String(Math.round(percent * 100) / 100);
}

/** The request for the chosen changes, or `null` when nothing would change. */
export function toBulkRequest(values: BulkEditFormValues): BulkRequest | null {
  const repriced = values.percent !== null && values.percent !== 0;
  const patch: BulkEditInput['patch'] = {
    ...(repriced && values.percent !== null
      ? {
          price: {
            field: values.priceField,
            percent: percentText(values.percent),
            rounding: values.rounding,
          },
        }
      : {}),
    ...(values.taxRate === KEEP ? {} : { tax: { taxRateBasisPoints: Number(values.taxRate) } }),
    ...(values.category === KEEP
      ? {}
      : { categoryId: values.category === NO_CATEGORY ? null : values.category }),
    ...(values.addTags.length > 0 ? { addTags: [...values.addTags] } : {}),
    ...(values.removeTags.length > 0 ? { removeTags: [...values.removeTags] } : {}),
    ...(values.status === KEEP ? {} : { status: values.status }),
  };
  const marketplace = values.marketplace === KEEP ? undefined : values.marketplace;
  if (Object.keys(patch).length === 0 && marketplace === undefined) return null;
  return { patch, ...(marketplace ? { marketplace } : {}) };
}

export const BulkEditFormSchema = BulkEditFields.refine((values) => toBulkRequest(values) !== null, {
  message: 'BULK_NOTHING_TO_CHANGE',
  path: ['root'],
});
