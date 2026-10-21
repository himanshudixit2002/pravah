import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const CustomerCreated = defineEvent(
  'CustomerCreated',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    source: z.enum(['manual', 'pos', 'import', 'storefront', 'claim', 'link']),
  }),
);

/** A platform user verified the phone/email a business recorded, so they may now see that business's documents. */
export const CustomerLinked = defineEvent(
  'CustomerLinked',
  1,
  z.object({
    organizationId: UuidSchema,
    customerId: UuidSchema,
    userId: UuidSchema,
    via: z.enum(['phone_otp', 'email_otp', 'invoice_qr']),
    linkedAt: IsoDateTimeSchema,
  }),
);

export const CustomerMerged = defineEvent(
  'CustomerMerged',
  1,
  z.object({
    organizationId: UuidSchema,
    survivorCustomerId: UuidSchema,
    mergedCustomerIds: z.array(UuidSchema),
  }),
);

export const customerEvents = { CustomerCreated, CustomerLinked, CustomerMerged } as const;
