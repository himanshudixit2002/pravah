import { z } from 'zod';
import {
  ACTION_MAX_LENGTH,
  ACTION_PATTERN,
  SUBJECT_ID_MAX_LENGTH,
  SUBJECT_TYPE_PATTERN,
} from '../domain/actions';
import { DEVICE_MAX_LENGTH } from '../domain/audit-entry';
import { IP_MAX_LENGTH } from '../domain/ip';
import { JsonValueSchema } from './json';

/**
 * What a server action or edge function passes when it records an action on behalf of the signed-in
 * user. Actor, organization and time always come from the session, never from the client.
 */
export const RecordAuditEntryInputSchema = z.object({
  action: z.string().max(ACTION_MAX_LENGTH).regex(ACTION_PATTERN),
  subjectType: z.string().max(ACTION_MAX_LENGTH).regex(SUBJECT_TYPE_PATTERN),
  subjectId: z.string().trim().min(1).max(SUBJECT_ID_MAX_LENGTH),
  before: JsonValueSchema.nullable().optional(),
  after: JsonValueSchema.nullable().optional(),
  ip: z.string().max(IP_MAX_LENGTH).nullable().optional(),
  device: z.string().max(DEVICE_MAX_LENGTH).nullable().optional(),
});
export type RecordAuditEntryInput = z.infer<typeof RecordAuditEntryInputSchema>;
