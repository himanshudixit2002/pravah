import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const UserRegistered = defineEvent(
  'UserRegistered',
  1,
  z.object({
    userId: UuidSchema,
    email: z.string().nullable(),
    phone: z.string().nullable(),
    method: z.enum(['password', 'magic_link', 'phone_otp', 'google']),
  }),
);

export const NewLoginDetected = defineEvent(
  'NewLoginDetected',
  1,
  z.object({
    userId: UuidSchema,
    sessionId: z.string(),
    deviceLabel: z.string().nullable(),
    ipAddress: z.string().nullable(),
    at: IsoDateTimeSchema,
  }),
);

export const identityEvents = { UserRegistered, NewLoginDetected } as const;
