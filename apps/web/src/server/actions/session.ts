'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { ROUTES } from '@/lib/routing/paths';
import { defineAction } from '../action';

/**
 * Signs this device out: clears the Supabase session cookies (Server Actions may write cookies)
 * and marks this device's row in the session registry revoked, then returns home.
 */
export const signOut = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx, session }, { identity }] = await Promise.all([actor(), container()]);
    const result = await identity.module.auth.signOut.execute(
      { scope: 'local', supabaseSessionId: session?.sessionId ?? null },
      ctx,
    );
    if (!result.ok) return result;
    redirect(ROUTES.home);
  },
  { name: 'signOut' },
);
