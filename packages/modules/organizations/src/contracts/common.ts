import { z } from 'zod';
import {
  BRANCH_CODE_PATTERN,
  GSTIN_PATTERN,
  HEX_COLOR_PATTERN,
  ISO_DATE_PATTERN,
  PAN_PATTERN,
  STATE_CODE_PATTERN,
  TIME_PATTERN,
  WEEKDAYS,
} from '../domain/validation';
import { type Address, type OpeningHours } from '../domain/branch';
import { type OrganizationContact } from '../domain/organization';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const VersionSchema = z.number().int().nonnegative();

const upper = (value: string) => value.trim().toUpperCase();

export const GstinSchema = z.string().transform(upper).pipe(z.string().regex(GSTIN_PATTERN));
export const PanSchema = z.string().transform(upper).pipe(z.string().regex(PAN_PATTERN));
export const StateCodeSchema = z.string().regex(STATE_CODE_PATTERN);
export const HexColorSchema = z.string().regex(HEX_COLOR_PATTERN);
export const BranchCodeSchema = z
  .string()
  .transform(upper)
  .pipe(z.string().regex(BRANCH_CODE_PATTERN));
export const TimeSchema = z.string().regex(TIME_PATTERN);
export const IsoDateSchema = z.string().regex(ISO_DATE_PATTERN);

export const AddressSchema = z.object({
  line1: z.string().max(200).nullable().default(null),
  line2: z.string().max(200).nullable().default(null),
  city: z.string().max(100).nullable().default(null),
  state: z.string().max(100).nullable().default(null),
  stateCode: StateCodeSchema.nullable().default(null),
  postalCode: z.string().max(20).nullable().default(null),
  country: z.string().length(2).default('IN'),
}) satisfies z.ZodType<Address, unknown>;

export const TimeRangeSchema = z.object({ open: TimeSchema, close: TimeSchema });

export const OpeningHoursSchema = z.object({
  weekly: z.partialRecord(z.enum(WEEKDAYS), z.array(TimeRangeSchema).max(4)).default({}),
  holidays: z.array(IsoDateSchema).max(60).default([]),
}) satisfies z.ZodType<OpeningHours, unknown>;

export const ContactSchema = z.object({
  phone: z.string().max(20).nullable().default(null),
  whatsapp: z.string().max(20).nullable().default(null),
  email: z.email().nullable().default(null),
  website: z.url().nullable().default(null),
  socialLinks: z.record(z.string().max(30), z.url()).default({}),
}) satisfies z.ZodType<OrganizationContact, unknown>;

export const ContactPatchSchema = ContactSchema.partial();

/** Use cases without parameters still take an input so every `execute` has the same shape. */
export const EmptyInputSchema = z.object({}).strict();
export type EmptyInput = z.infer<typeof EmptyInputSchema>;
