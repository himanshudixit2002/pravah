import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const OrganizationCreated = defineEvent(
  'OrganizationCreated',
  1,
  z.object({
    organizationId: UuidSchema,
    name: z.string(),
    slug: z.string(),
    planCode: z.string(),
    ownerUserId: UuidSchema,
    categoryKeys: z.array(z.string()),
  }),
);

export const MemberJoined = defineEvent(
  'MemberJoined',
  1,
  z.object({
    organizationId: UuidSchema,
    userId: UuidSchema,
    roleKey: z.string(),
    branchIds: z.array(UuidSchema),
  }),
);

export const MemberRemoved = defineEvent(
  'MemberRemoved',
  1,
  z.object({ organizationId: UuidSchema, userId: UuidSchema }),
);

export const BranchCreated = defineEvent(
  'BranchCreated',
  1,
  z.object({
    organizationId: UuidSchema,
    branchId: UuidSchema,
    name: z.string(),
    isDefault: z.boolean(),
  }),
);

export const OrganizationVerified = defineEvent(
  'OrganizationVerified',
  1,
  z.object({ organizationId: UuidSchema, verifiedAt: IsoDateTimeSchema }),
);

export const organizationEvents = {
  OrganizationCreated,
  MemberJoined,
  MemberRemoved,
  BranchCreated,
  OrganizationVerified,
} as const;
