import { MAX_PAGE_SIZE } from '@pravah/kernel';
import { z } from 'zod';
import { ACTION_MAX_LENGTH, SUBJECT_ID_MAX_LENGTH } from '../domain/actions';
import { ActorTypeSchema } from './audit-entry';

const PageSchema = z.object({
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().min(1).optional(),
});

/** Filters an organization member applies to their own audit log. The organization comes from the actor context. */
export const AuditFilterInputSchema = PageSchema.extend({
  actorId: z.uuid().optional(),
  actorType: ActorTypeSchema.optional(),
  action: z.string().min(1).max(ACTION_MAX_LENGTH).optional(),
  actionPrefix: z.string().min(1).max(ACTION_MAX_LENGTH).optional(),
  subjectType: z.string().min(1).max(ACTION_MAX_LENGTH).optional(),
  subjectId: z.string().min(1).max(SUBJECT_ID_MAX_LENGTH).optional(),
  correlationId: z.string().min(1).max(200).optional(),
  /** Inclusive, ISO 8601. */
  from: z.iso.datetime({ offset: true }).optional(),
  /** Exclusive, ISO 8601. */
  to: z.iso.datetime({ offset: true }).optional(),
});
export type AuditFilterInput = z.infer<typeof AuditFilterInputSchema>;

/** Platform admins pick a scope: platform-only entries, one organization, or everything. */
export const PlatformAuditFilterInputSchema = AuditFilterInputSchema.extend({
  scope: z.enum(['platform', 'all']).default('platform'),
  organizationId: z.uuid().optional(),
});
export type PlatformAuditFilterInput = z.input<typeof PlatformAuditFilterInputSchema>;
export type PlatformAuditFilter = z.output<typeof PlatformAuditFilterInputSchema>;
