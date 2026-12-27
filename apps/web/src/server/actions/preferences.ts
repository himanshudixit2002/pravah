'use server';

import { ok } from '@pravah/kernel';
import { cookies } from 'next/headers';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, LOCALES } from '@/i18n/config';
import { defineAction } from '../action';

/**
 * The language switcher: stores the choice in the locale cookie (no locale in URLs) and refreshes
 * the page so every Server Component re-renders in the new language. Signed-in users' profile
 * preference is updated by the account settings page (identity-access `UpdatePreferences`).
 */
export const setLocale = defineAction(
  z.object({ locale: z.enum(LOCALES) }),
  async ({ locale }) => {
    (await cookies()).set(LOCALE_COOKIE, locale, {
      path: '/',
      sameSite: 'lax',
      maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    });
    refresh();
    return ok({ locale });
  },
  { name: 'setLocale' },
);
