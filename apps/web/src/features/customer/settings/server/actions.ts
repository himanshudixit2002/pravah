'use server';

import { ok, requireActor } from '@pravah/kernel';
import { cookies } from 'next/headers';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { getPasswordRecovery } from '@/features/auth/server/request-state';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS } from '@/i18n/config';
import { defineAction } from '@/server/action';
import {
  ChangePasswordFormSchema,
  LinkCodeFormSchema,
  LinkContactFormSchema,
  PreferencesFormSchema,
  ProfileFormSchema,
} from '../schemas';

/**
 * The account settings' Server Actions. Each re-validates with the form's schema, acts as the
 * signed-in customer through identity-access or customers (RLS checks every write again) and
 * refreshes the page so the server-rendered settings show the new state.
 */

const DELETION_SOURCE = 'account_settings';

export const updateAccountProfile = defineAction(
  ProfileFormSchema.extend({ expectedVersion: z.number().int().positive() }),
  async (input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const updated = await identity.module.updateProfile.execute(input, ctx);
    if (updated.ok) refresh();
    return updated;
  },
  { name: 'customer.updateProfile' },
);

/** Saves the preferences; a new language also becomes the UI language of this browser at once. */
export const updateAccountPreferences = defineAction(
  PreferencesFormSchema,
  async (input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const updated = await identity.module.updatePreferences.execute(input, ctx);
    if (!updated.ok) return updated;
    (await cookies()).set(LOCALE_COOKIE, updated.value.locale, {
      path: '/',
      sameSite: 'lax',
      maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    });
    refresh();
    return updated;
  },
  { name: 'customer.updatePreferences' },
);

/** Sets a new password on the signed-in session (accounts that signed up by code get one too). */
export const changeAccountPassword = defineAction(
  ChangePasswordFormSchema,
  async ({ password }, { actor }) => {
    const [{ ctx }, recovery] = await Promise.all([actor(), getPasswordRecovery()]);
    const user = requireActor(ctx);
    if (!user.ok) return user;
    return recovery.updatePassword(password);
  },
  { name: 'customer.changePassword' },
);

export const revokeAccountSession = defineAction(
  z.object({ sessionId: z.uuid() }),
  async (input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const revoked = await identity.module.revokeSession.execute(input, ctx);
    if (revoked.ok) refresh();
    return revoked;
  },
  { name: 'customer.revokeSession' },
);

/** Ends every other session at the auth provider and in the device list; this one stays. */
export const revokeOtherAccountSessions = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx, session }, { identity }] = await Promise.all([actor(), container()]);
    const revoked = await identity.module.revokeOtherSessions.execute(
      { currentSupabaseSessionId: session?.sessionId ?? null },
      ctx,
    );
    if (revoked.ok) refresh();
    return revoked;
  },
  { name: 'customer.revokeOtherSessions' },
);

/** Removes an authenticator (a verified one turns two-step verification off). */
export const removeTwoFactorMethod = defineAction(
  z.object({ factorId: z.string().min(1).max(128) }),
  async (input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const removed = await identity.module.auth.unenrollMfaFactor.execute(input, ctx);
    if (!removed.ok) return removed;
    refresh();
    return ok({ factorId: input.factorId });
  },
  { name: 'customer.removeTwoFactor' },
);

/** Queues "export my data"; a pending request is returned instead of a duplicate. */
export const requestAccountDataExport = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const job = await identity.module.requestDataExport.execute({}, ctx);
    if (job.ok) refresh();
    return job;
  },
  { name: 'customer.requestDataExport' },
);

/** Schedules the deletion after the grace period; the account keeps working until then. */
export const scheduleAccountDeletion = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const scheduled = await identity.module.requestAccountDeletion.execute(
      { source: DELETION_SOURCE },
      ctx,
    );
    if (scheduled.ok) refresh();
    return scheduled;
  },
  { name: 'customer.scheduleDeletion' },
);

export const cancelAccountDeletion = defineAction(
  z.object({}),
  async (_input, { actor, container }) => {
    const [{ ctx }, { identity }] = await Promise.all([actor(), container()]);
    const cancelled = await identity.module.cancelAccountDeletion.execute(
      { source: DELETION_SOURCE },
      ctx,
    );
    if (cancelled.ok) refresh();
    return cancelled;
  },
  { name: 'customer.cancelDeletion' },
);

/**
 * "A business has my number": sends a one-time code to that contact when any business recorded it
 * (server-side only, ADR-0074: the code never reaches this browser).
 */
export const startBusinessLink = defineAction(
  LinkContactFormSchema,
  async ({ contact }, { actor, container }) => {
    const [{ ctx }, { customers }] = await Promise.all([actor(), container()]);
    return customers.useCases.startLinkVerification.execute({ contact }, ctx);
  },
  { name: 'customer.startBusinessLink' },
);

/** Checks the code; on success every business holding that contact is linked to the account. */
export const confirmBusinessLink = defineAction(
  LinkCodeFormSchema.extend({ verificationId: z.uuid() }),
  async (input, { actor, container }) => {
    const [{ ctx }, { customers }] = await Promise.all([actor(), container()]);
    const linked = await customers.useCases.confirmLinkVerification.execute(input, ctx);
    if (linked.ok) refresh();
    return linked;
  },
  { name: 'customer.confirmBusinessLink' },
);
