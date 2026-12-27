'use server';

import { type AsyncResult } from '@pravah/kernel';
import { UpdatePreferencesInputSchema, type PreferencesDto } from '@pravah/notifications';
import {
  UpdateSettingsInputSchema,
  type ClosureRequestDto,
  type SettingsDto,
} from '@pravah/organizations';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { OrgSlugSchema } from '@/features/company/shared/org-slug';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';

/**
 * Settings page actions. Each one resolves the member from the slug (404 for non-members) and
 * lets the organizations / notifications use cases check `organization.manage`,
 * `organization.close` or the user's own identity; RLS checks again.
 */

/** One settings section with the version the page loaded (optimistic concurrency). */
export const updateSettings = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: UpdateSettingsInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<SettingsDto> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const saved = await organizations.useCases.updateSettings.execute(input, actor.ctx);
    if (saved.ok) {
      // Delivery options and the locale show on the public storefront.
      expireTags(
        cacheTags.org(actor.organization.id),
        cacheTags.storefront(actor.organization.slug),
      );
      refresh();
    }
    return saved;
  },
  { name: 'settings.update' },
);

/** The signed-in member's own delivery choices per notification category. */
export const updateMyNotificationPreferences = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: UpdatePreferencesInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<PreferencesDto> => {
    const [actor, { notifications }] = await Promise.all([orgActor(orgSlug), container()]);
    return notifications.useCases.updatePreferences.execute(input, actor.ctx);
  },
  { name: 'settings.notificationPreferences' },
);

/** Second step of account closure: the owner retyped the business address. */
export const requestClosure = defineAction(
  z.object({ orgSlug: OrgSlugSchema, confirmSlug: z.string().trim().toLowerCase().min(1).max(60) }),
  async ({ orgSlug, confirmSlug }, { orgActor, container }): AsyncResult<ClosureRequestDto> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const requested = await organizations.useCases.requestClosure.execute(
      { confirmSlug },
      actor.ctx,
    );
    if (requested.ok) refresh();
    return requested;
  },
  { name: 'settings.requestClosure' },
);

export const cancelClosure = defineAction(
  z.object({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug }, { orgActor, container }): AsyncResult<ClosureRequestDto> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const cancelled = await organizations.useCases.cancelClosure.execute({}, actor.ctx);
    if (cancelled.ok) refresh();
    return cancelled;
  },
  { name: 'settings.cancelClosure' },
);
