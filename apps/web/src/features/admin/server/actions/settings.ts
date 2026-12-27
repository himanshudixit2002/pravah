'use server';

import { type AsyncResult } from '@pravah/kernel';
import { UpdateGlobalSettingsInputSchema, type GlobalSettingsDto } from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { adminActionScope } from '../action-scope';

/** Saves the changed global settings, each against the version the form loaded. */
export const updateGlobalSettings = defineAction(
  UpdateGlobalSettingsInputSchema,
  async (input, context): AsyncResult<GlobalSettingsDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.updateGlobalSettings.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.updateGlobalSettings' },
);
