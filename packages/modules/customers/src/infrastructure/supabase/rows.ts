import { IsoDateTimeSchema, UuidSchema } from '@pravah/events';
import {
  CommonErrors,
  Money,
  asId,
  err,
  ok,
  type CustomerId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { CustomerFactsDtoSchema, type CustomerFactsDto } from '../../contracts';
import { type AddressProps } from '../../domain/address';
import { type CustomerProps } from '../../domain/customer';
import { type CustomerFacts } from '../../domain/facts';
import { type LinkVerificationView } from '../../domain/link-verification';
import { LINK_REJECTION_CODES, type LinkedBusiness } from '../../domain/ports';
import { type NormalizedProfile } from '../../domain/profile';
import { type SegmentProps } from '../../domain/segment';
import { validateSegmentConditions } from '../../domain/segment-dsl';
import { type CustomerStats } from '../../domain/stats';
import { CONTACT_TYPES, CUSTOMER_SOURCES, CUSTOMER_STATUSES } from '../../domain/types';

/** `bigint` columns arrive as JSON numbers through PostgREST and as strings when rendered by `to_jsonb`. */
const BigIntColumn = z
  .union([z.number(), z.string().regex(/^-?\d+$/)])
  .transform((v) => BigInt(typeof v === 'number' ? Math.trunc(v) : v));

const ConsentColumn = z.object({
  marketing: z.boolean().default(false),
  whatsapp: z.boolean().default(false),
});

export const CUSTOMER_COLUMNS =
  'id, organization_id, display_name, phone, email, gstin, is_b2b, birthday, tags, notes, consent, user_id, linked_at, merged_into_id, source, status, version, created_at, updated_at, created_by, deleted_at';

export const CustomerRowSchema = z.object({
  id: UuidSchema,
  organization_id: UuidSchema,
  display_name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  is_b2b: z.boolean(),
  birthday: z.string().nullable(),
  tags: z.array(z.string()),
  notes: z.string().nullable(),
  consent: ConsentColumn,
  user_id: UuidSchema.nullable(),
  linked_at: IsoDateTimeSchema.nullable(),
  merged_into_id: UuidSchema.nullable(),
  source: z.enum(CUSTOMER_SOURCES),
  status: z.enum(CUSTOMER_STATUSES),
  version: z.number().int().positive(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
  created_by: UuidSchema.nullable(),
  deleted_at: IsoDateTimeSchema.nullable(),
});
export type CustomerRow = z.infer<typeof CustomerRowSchema>;

export function toCustomerProps(row: CustomerRow): CustomerProps {
  return {
    id: asId<'CustomerId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    displayName: row.display_name,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    isB2b: row.is_b2b,
    birthday: row.birthday,
    tags: row.tags,
    notes: row.notes,
    consent: row.consent,
    userId: row.user_id === null ? null : asId<'UserId'>(row.user_id),
    linkedAt: row.linked_at === null ? null : new Date(row.linked_at),
    mergedIntoId: row.merged_into_id === null ? null : asId<'CustomerId'>(row.merged_into_id),
    source: row.source,
    status: row.status,
    version: row.version,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    createdBy: row.created_by === null ? null : asId<'UserId'>(row.created_by),
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at),
  };
}

export function customerToRow(props: CustomerProps): CustomerRow {
  return {
    id: props.id,
    organization_id: props.organizationId,
    display_name: props.displayName,
    phone: props.phone,
    email: props.email,
    gstin: props.gstin,
    is_b2b: props.isB2b,
    birthday: props.birthday,
    tags: [...props.tags],
    notes: props.notes,
    consent: { ...props.consent },
    user_id: props.userId,
    linked_at: props.linkedAt === null ? null : props.linkedAt.toISOString(),
    merged_into_id: props.mergedIntoId,
    source: props.source,
    status: props.status,
    version: props.version,
    created_at: props.createdAt.toISOString(),
    updated_at: props.updatedAt.toISOString(),
    created_by: props.createdBy,
    deleted_at: props.deletedAt === null ? null : props.deletedAt.toISOString(),
  };
}

/**
 * The columns a save may change through PostgREST: the profile fields plus the soft-delete pair
 * (`active -> deleted` is the one status change the column guard allows). Linking and merging are owned
 * by SQL functions and never travel this way.
 */
export function editableColumns(customer: CustomerProps): Record<string, unknown> {
  return {
    display_name: customer.displayName,
    phone: customer.phone,
    email: customer.email,
    gstin: customer.gstin,
    is_b2b: customer.isB2b,
    birthday: customer.birthday,
    tags: [...customer.tags],
    notes: customer.notes,
    consent: { ...customer.consent },
    status: customer.status,
    deleted_at: customer.deletedAt === null ? null : customer.deletedAt.toISOString(),
  };
}

/** The camelCase profile JSON the SQL functions read (`p_profile`, import rows, merge patches). */
export const ProfileJsonSchema = z.object({
  displayName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  isB2b: z.boolean(),
  birthday: z.string().nullable(),
  tags: z.array(z.string()),
  notes: z.string().nullable(),
  consent: ConsentColumn,
});
export type ProfileJson = z.infer<typeof ProfileJsonSchema>;

export function profileToJson(profile: NormalizedProfile): ProfileJson {
  return {
    displayName: profile.displayName,
    phone: profile.phone,
    email: profile.email,
    gstin: profile.gstin,
    isB2b: profile.isB2b,
    birthday: profile.birthday,
    tags: [...profile.tags],
    notes: profile.notes,
    consent: { ...profile.consent },
  };
}

export const ADDRESS_COLUMNS =
  'id, customer_id, organization_id, label, line1, line2, city, state_code, pincode, country, latitude, longitude, is_default, created_at, updated_at, created_by';

export const AddressRowSchema = z.object({
  id: UuidSchema,
  customer_id: UuidSchema,
  organization_id: UuidSchema,
  label: z.string().nullable(),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  state_code: z.string().nullable(),
  pincode: z.string().nullable(),
  country: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  is_default: z.boolean(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
  created_by: UuidSchema.nullable(),
});
export type AddressRow = z.infer<typeof AddressRowSchema>;

export function toAddressProps(row: AddressRow): AddressProps {
  return {
    id: asId<'AddressId'>(row.id),
    customerId: asId<'CustomerId'>(row.customer_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    label: row.label,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    stateCode: row.state_code,
    pincode: row.pincode,
    country: row.country,
    latitude: row.latitude,
    longitude: row.longitude,
    isDefault: row.is_default,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    createdBy: row.created_by === null ? null : asId<'UserId'>(row.created_by),
  };
}

export function addressToRow(address: AddressProps): AddressRow {
  return {
    id: address.id,
    customer_id: address.customerId,
    organization_id: address.organizationId,
    label: address.label,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    state_code: address.stateCode,
    pincode: address.pincode,
    country: address.country,
    latitude: address.latitude,
    longitude: address.longitude,
    is_default: address.isDefault,
    created_at: address.createdAt.toISOString(),
    updated_at: address.updatedAt.toISOString(),
    created_by: address.createdBy,
  };
}

export const SEGMENT_COLUMNS =
  'id, organization_id, key, name, conditions, is_system, version, created_at, updated_at, created_by, deleted_at';

export const SegmentRowSchema = z.object({
  id: UuidSchema,
  organization_id: UuidSchema,
  key: z.string(),
  name: z.string(),
  conditions: z.unknown(),
  is_system: z.boolean(),
  version: z.number().int().positive(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
  created_by: UuidSchema.nullable(),
  deleted_at: IsoDateTimeSchema.nullable(),
});
export type SegmentRow = z.infer<typeof SegmentRowSchema>;

/** Stored conditions were validated on the way in; a row that fails now is corrupt, not a user error. */
export function toSegmentProps(row: SegmentRow): Result<SegmentProps> {
  const conditions = validateSegmentConditions(row.conditions);
  if (!conditions.ok) {
    return err(
      CommonErrors.Unexpected({
        reason: 'stored segment conditions are invalid',
        segmentId: row.id,
      }),
    );
  }
  return ok({
    id: asId<'SegmentId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    key: row.key,
    name: row.name,
    conditions: conditions.value,
    isSystem: row.is_system,
    version: row.version,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    createdBy: row.created_by === null ? null : asId<'UserId'>(row.created_by),
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at),
  });
}

export function segmentToRow(segment: SegmentProps): SegmentRow {
  return {
    id: segment.id,
    organization_id: segment.organizationId,
    key: segment.key,
    name: segment.name,
    conditions: segment.conditions,
    is_system: segment.isSystem,
    version: segment.version,
    created_at: segment.createdAt.toISOString(),
    updated_at: segment.updatedAt.toISOString(),
    created_by: segment.createdBy,
    deleted_at: segment.deletedAt === null ? null : segment.deletedAt.toISOString(),
  };
}

export const STATS_COLUMNS =
  'customer_id, organization_id, visit_count, lifetime_spend_minor, outstanding_minor, currency, first_purchase_at, last_purchase_at, updated_at';

export const StatsRowSchema = z.object({
  customer_id: UuidSchema,
  organization_id: UuidSchema,
  visit_count: z.number().int().nonnegative(),
  lifetime_spend_minor: BigIntColumn,
  outstanding_minor: BigIntColumn,
  currency: z.string().length(3),
  first_purchase_at: IsoDateTimeSchema.nullable(),
  last_purchase_at: IsoDateTimeSchema.nullable(),
  updated_at: IsoDateTimeSchema,
});
export type StatsRow = z.infer<typeof StatsRowSchema>;

export function toCustomerStats(row: StatsRow): CustomerStats {
  return {
    customerId: asId<'CustomerId'>(row.customer_id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    visitCount: row.visit_count,
    lifetimeSpend: Money.of(row.lifetime_spend_minor, row.currency),
    outstanding: Money.of(row.outstanding_minor, row.currency),
    firstPurchaseAt: row.first_purchase_at === null ? null : new Date(row.first_purchase_at),
    lastPurchaseAt: row.last_purchase_at === null ? null : new Date(row.last_purchase_at),
    updatedAt: new Date(row.updated_at),
  };
}

export function statsToRow(stats: CustomerStats): StatsRow {
  return {
    customer_id: stats.customerId,
    organization_id: stats.organizationId,
    visit_count: stats.visitCount,
    lifetime_spend_minor: stats.lifetimeSpend.amount,
    outstanding_minor: stats.outstanding.amount,
    currency: stats.lifetimeSpend.currency.code,
    first_purchase_at: stats.firstPurchaseAt === null ? null : stats.firstPurchaseAt.toISOString(),
    last_purchase_at: stats.lastPurchaseAt === null ? null : stats.lastPurchaseAt.toISOString(),
    updated_at: stats.updatedAt.toISOString(),
  };
}

/** The columns `authenticated` may select on `customer_link_verifications`; the hash and contact never leave. */
export const VERIFICATION_COLUMNS =
  'id, user_id, contact_type, contact_masked, expires_at, attempts, max_attempts, verified_at, created_at';

export const VerificationViewRowSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  contact_type: z.enum(CONTACT_TYPES),
  contact_masked: z.string(),
  expires_at: IsoDateTimeSchema,
  attempts: z.number().int().nonnegative(),
  max_attempts: z.number().int().positive(),
  verified_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
});
export type VerificationViewRow = z.infer<typeof VerificationViewRowSchema>;

/** `customers_start_link`: the safe view plus whether any business recorded the contact. */
export const StartLinkResultSchema = VerificationViewRowSchema.extend({ matched: z.boolean() });

export function toVerificationView(row: VerificationViewRow): LinkVerificationView {
  return {
    id: asId<'LinkVerificationId'>(row.id),
    userId: asId<'UserId'>(row.user_id),
    contactType: row.contact_type,
    contactMasked: row.contact_masked,
    expiresAt: new Date(row.expires_at),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    verifiedAt: row.verified_at === null ? null : new Date(row.verified_at),
    createdAt: new Date(row.created_at),
  };
}

export function verificationViewToRow(view: LinkVerificationView): VerificationViewRow {
  return {
    id: view.id,
    user_id: view.userId,
    contact_type: view.contactType,
    contact_masked: view.contactMasked,
    expires_at: view.expiresAt.toISOString(),
    attempts: view.attempts,
    max_attempts: view.maxAttempts,
    verified_at: view.verifiedAt === null ? null : view.verifiedAt.toISOString(),
    created_at: view.createdAt.toISOString(),
  };
}

export const VerifiedContactRowSchema = z.object({
  user_id: UuidSchema,
  contact_type: z.enum(CONTACT_TYPES),
  contact_value: z.string(),
  verified_at: IsoDateTimeSchema,
});

export const LinkedBusinessRowSchema = z.object({
  organization_id: UuidSchema,
  organization_slug: z.string(),
  organization_name: z.string(),
  customer_id: UuidSchema,
  linked_at: IsoDateTimeSchema,
});
export type LinkedBusinessRow = z.infer<typeof LinkedBusinessRowSchema>;

export function toLinkedBusiness(row: LinkedBusinessRow): LinkedBusiness {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    organizationSlug: row.organization_slug,
    organizationName: row.organization_name,
    customerId: asId<'CustomerId'>(row.customer_id),
    linkedAt: new Date(row.linked_at),
  };
}

export const ImportResultRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  action: z.enum(['created', 'updated', 'failed']),
  customerId: UuidSchema.nullable(),
  error: z.string().nullable(),
});

const LinkedRefSchema = z.object({ organizationId: UuidSchema, customerId: UuidSchema });

export const ConfirmLinkResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('linked'), linked: z.array(LinkedRefSchema) }),
  z.object({
    status: z.literal('rejected'),
    code: z.enum(LINK_REJECTION_CODES),
    attemptsRemaining: z.number().int().nonnegative(),
  }),
]);

export const QrLinkResultSchema = z.object({
  outcome: z.enum(['linked', 'already_linked', 'verification_required']),
  organizationId: UuidSchema,
  customerId: UuidSchema,
  contact: z.object({ type: z.enum(CONTACT_TYPES), value: z.string() }).nullable(),
});

export const DuplicatePairRowSchema = z.object({
  customer_id_a: UuidSchema,
  customer_id_b: UuidSchema,
  score: z.number(),
});

export const SegmentPreviewResultSchema = z.object({
  count: z.number().int().nonnegative(),
  sample: z.array(CustomerRowSchema),
});

export const CustomerUserRowSchema = z.object({ customer_id: UuidSchema, user_id: UuidSchema });

/** `customers_facts` returns the same JSON the `CustomerFactsDto` contract describes. */
export const FactsResultSchema = CustomerFactsDtoSchema;

export function toCustomerFacts(dto: CustomerFactsDto): CustomerFacts {
  return {
    organizationId: asId<'OrganizationId'>(dto.organizationId),
    customerId: asId<'CustomerId'>(dto.customerId),
    visitCount: dto.visitCount,
    lifetimeSpend: Money.fromJSON(dto.lifetimeSpend),
    outstanding: Money.fromJSON(dto.outstanding),
    firstPurchaseAt: dto.firstPurchaseAt === null ? null : new Date(dto.firstPurchaseAt),
    lastPurchaseAt: dto.lastPurchaseAt === null ? null : new Date(dto.lastPurchaseAt),
    segmentIds: dto.segmentIds.map((id) => asId<'SegmentId'>(id)),
    segmentKeys: dto.segmentKeys,
    tags: dto.tags,
    isB2b: dto.isB2b,
    birthday: dto.birthday,
    linkedUserId: dto.linkedUserId,
  };
}

export function parseRow<T>(schema: z.ZodType<T>, data: unknown): Result<T> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      reason: 'row failed validation',
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

export function parseRows<T>(schema: z.ZodType<T>, data: unknown): Result<T[]> {
  return parseRow(z.array(schema), Array.isArray(data) ? data : data === null ? [] : data);
}

export function userIdOf(value: string): UserId {
  return asId<'UserId'>(value);
}

export function customerIdOf(value: string): CustomerId {
  return asId<'CustomerId'>(value);
}
