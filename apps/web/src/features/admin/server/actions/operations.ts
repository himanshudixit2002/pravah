'use server';

import { type AsyncResult } from '@pravah/kernel';
import { RetryFailedEventInputSchema, type RetriedEventDto } from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { adminActionScope } from '../action-scope';

/** Queues an undelivered outbox event again (audited by the module). */
export const retryFailedEvent = defineAction(
  RetryFailedEventInputSchema,
  async (input, context): AsyncResult<RetriedEventDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.retryFailedEvent.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.retryFailedEvent' },
);
