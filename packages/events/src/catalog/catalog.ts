import { z } from 'zod';
import { defineEvent } from '../envelope';
import { UuidSchema } from '../schemas';

export const ProductPublished = defineEvent(
  'ProductPublished',
  1,
  z.object({ organizationId: UuidSchema, productId: UuidSchema }),
);
export const ProductUnpublished = defineEvent(
  'ProductUnpublished',
  1,
  z.object({ organizationId: UuidSchema, productId: UuidSchema }),
);
export const ProductUpdated = defineEvent(
  'ProductUpdated',
  1,
  z.object({
    organizationId: UuidSchema,
    productId: UuidSchema,
    changedFields: z.array(z.string()),
  }),
);

export const catalogEvents = { ProductPublished, ProductUnpublished, ProductUpdated } as const;
