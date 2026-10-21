import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const NotificationDispatched = defineEvent(
  'NotificationDispatched',
  1,
  z.object({
    notificationId: UuidSchema,
    userId: UuidSchema,
    templateKey: z.string(),
    channels: z.array(z.enum(['push', 'in_app', 'email', 'sms', 'whatsapp'])),
    at: IsoDateTimeSchema,
  }),
);

export const notificationEvents = { NotificationDispatched } as const;
