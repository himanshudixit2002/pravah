'use server';

import { type AsyncResult } from '@pravah/kernel';
import {
  AddToBlocklistInputSchema,
  RemoveFromBlocklistInputSchema,
  ResolveRiskSignalInputSchema,
  type BlocklistEntryDto,
  type RiskResolutionDto,
} from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { adminActionScope } from '../action-scope';

/** Resolves a risk signal, or blocks the values behind it (1 to 10 blocklist entries). */
export const resolveRiskSignal = defineAction(
  ResolveRiskSignalInputSchema,
  async (input, context): AsyncResult<RiskResolutionDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.resolveRiskSignal.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.resolveRiskSignal' },
);

/** Blocks a phone, email, device, IP address or user (normalised by the module). */
export const addToBlocklist = defineAction(
  AddToBlocklistInputSchema,
  async (input, context): AsyncResult<BlocklistEntryDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.addToBlocklist.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.addToBlocklist' },
);

export const removeFromBlocklist = defineAction(
  RemoveFromBlocklistInputSchema,
  async (input, context): AsyncResult<BlocklistEntryDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.removeFromBlocklist.execute(input, ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'admin.removeFromBlocklist' },
);
