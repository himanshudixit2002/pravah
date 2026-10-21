import { z } from 'zod';
import { validateSegmentConditions, type SegmentConditions } from '../domain/segment-dsl';
import { CONTACT_TYPES, CUSTOMER_SOURCES, CUSTOMER_STATUSES, LINK_VIAS } from '../domain/types';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();

/** Money crosses boundaries as minor units in a string plus an ISO code (ADR-0007). */
export const MoneyJsonSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyJson = z.infer<typeof MoneyJsonSchema>;

export const ConsentSchema = z.object({ marketing: z.boolean(), whatsapp: z.boolean() });
export const ConsentPatchSchema = ConsentSchema.partial();

export const CustomerStatusSchema = z.enum(CUSTOMER_STATUSES);
export const CustomerSourceSchema = z.enum(CUSTOMER_SOURCES);
export const ContactTypeSchema = z.enum(CONTACT_TYPES);
export const LinkViaSchema = z.enum(LINK_VIAS);

export const TagsSchema = z.array(z.string().max(60)).max(50);

/** Untrusted JSON validated by the domain DSL validator, so there is one source of truth for the rules. */
export const SegmentConditionsSchema = z.unknown().transform((raw, ctx): SegmentConditions => {
  const result = validateSegmentConditions(raw);
  if (!result.ok) {
    ctx.addIssue({
      code: 'custom',
      message: `${result.error.message}: ${JSON.stringify(result.error.details)}`,
    });
    return z.NEVER;
  }
  return result.value;
});

export const PageInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).optional(),
});
