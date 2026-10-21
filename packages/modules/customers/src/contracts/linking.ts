import { z } from 'zod';
import { OTP_LENGTH } from '../domain/link-verification';
import { ContactTypeSchema, IsoDateTimeSchema, UuidSchema } from './schemas';

/** The customer types the phone or email a business recorded for them. */
export const LinkVerificationInputSchema = z.object({
  contact: z.string().trim().min(3).max(254),
  contactType: ContactTypeSchema.optional(),
});
export type LinkVerificationInput = z.infer<typeof LinkVerificationInputSchema>;

export const ConfirmLinkInputSchema = z.object({
  verificationId: UuidSchema,
  otp: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `${OTP_LENGTH} digits`),
});
export type ConfirmLinkInput = z.infer<typeof ConfirmLinkInputSchema>;

/** `customerId` comes from a signed invoice QR the sales module verified. */
export const LinkByInvoiceQrInputSchema = z.object({ customerId: UuidSchema });
export type LinkByInvoiceQrInput = z.infer<typeof LinkByInvoiceQrInputSchema>;

export const LinkVerificationDtoSchema = z.object({
  id: UuidSchema,
  contactType: ContactTypeSchema,
  contactMasked: z.string(),
  expiresAt: IsoDateTimeSchema,
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  verifiedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type LinkVerificationDto = z.infer<typeof LinkVerificationDtoSchema>;

export const LinkedRefDtoSchema = z.object({ organizationId: UuidSchema, customerId: UuidSchema });

export const LinkConfirmDtoSchema = z.object({ linked: z.array(LinkedRefDtoSchema) });
export type LinkConfirmDto = z.infer<typeof LinkConfirmDtoSchema>;

export const QrLinkDtoSchema = z.object({
  status: z.enum(['linked', 'already_linked', 'verification_required']),
  organizationId: UuidSchema,
  customerId: UuidSchema,
  verification: LinkVerificationDtoSchema.nullable(),
});
export type QrLinkDto = z.infer<typeof QrLinkDtoSchema>;

export const LinkedBusinessDtoSchema = z.object({
  organizationId: UuidSchema,
  organizationSlug: z.string(),
  organizationName: z.string(),
  customerId: UuidSchema,
  linkedAt: IsoDateTimeSchema,
});
export type LinkedBusinessDto = z.infer<typeof LinkedBusinessDtoSchema>;
