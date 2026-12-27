'use server';

import { z } from 'zod';
import { defineAction } from '../action';

/**
 * Inbox mutations behind the notification bell. The client updates its cache optimistically and
 * reconciles with the returned count; RLS limits updates to the signed-in user's own rows.
 */
export const markNotificationsRead = defineAction(
  z.object({ ids: z.array(z.uuid()).min(1).max(200) }),
  async (input, { actor, container }) => {
    const [{ ctx }, { notifications }] = await Promise.all([actor(), container()]);
    return notifications.useCases.markRead.execute(input, ctx);
  },
  { name: 'markNotificationsRead' },
);

export const markAllNotificationsRead = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx }, { notifications }] = await Promise.all([actor(), container()]);
    return notifications.useCases.markAllRead.execute({}, ctx);
  },
  { name: 'markAllNotificationsRead' },
);
