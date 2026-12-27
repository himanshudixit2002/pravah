'use server';

import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { UpdateCustomerPreferencesSchema } from '../schemas';

/**
 * Saves the customer categories' channels and quiet hours (business categories keep their values).
 * The notifications domain re-checks every rule; RLS limits the rows to the signed-in user.
 */
export const updateNotificationPreferences = defineAction(
  UpdateCustomerPreferencesSchema,
  async (input, { actor, container }) => {
    const [{ ctx }, { notifications }] = await Promise.all([actor(), container()]);
    const saved = await notifications.useCases.updatePreferences.execute(input, ctx);
    if (saved.ok) refresh();
    return saved;
  },
  { name: 'customer.updateNotificationPreferences' },
);
