'use server';

import { ok, type AsyncResult } from '@pravah/kernel';
import {
  StartImpersonationInputSchema,
  type ImpersonationGrantDto,
} from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { clientIp, describeDevice } from '@/lib/device';
import { defineAction } from '@/server/action';
import { adminActionScope } from '../action-scope';
import {
  clearImpersonationToken,
  readImpersonationToken,
  writeImpersonationToken,
} from '../impersonation';

/** The form sends who, why and the consent; the request itself supplies address and device. */
const StartInputSchema = StartImpersonationInputSchema.omit({ ip: true, device: true });

/**
 * Starts "view as" (consent reference required, 30-minute time box, audited by the audit module).
 * The raw token goes straight into the http-only cookie; the browser only learns the grant. A
 * session this browser still holds is ended first, so one admin never leaves two open.
 */
export const startImpersonation = defineAction(
  StartInputSchema,
  async (input, context): AsyncResult<ImpersonationGrantDto> => {
    const [{ platformAdmin, ctx }, headerStore, previous] = await Promise.all([
      adminActionScope(context),
      headers(),
      readImpersonationToken(),
    ]);
    if (previous !== null) {
      // Best effort: an expired or already ended session simply has nothing left to end.
      await platformAdmin.useCases.endImpersonation.execute({ token: previous }, ctx);
    }
    const started = await platformAdmin.useCases.startImpersonation.execute(
      {
        ...input,
        ip: clientIp(headerStore),
        device: describeDevice(headerStore.get('user-agent')),
      },
      ctx,
    );
    if (!started.ok) return started;
    await writeImpersonationToken(started.value.token, new Date(started.value.grant.expiresAt));
    refresh();
    return ok(started.value.grant);
  },
  { name: 'admin.startImpersonation' },
);

/**
 * Ends a session from the console's list. When it is the one this browser holds, the cookie goes
 * too.
 */
export const endImpersonation = defineAction(
  z.object({ sessionId: z.uuid() }),
  async ({ sessionId }, context): AsyncResult<ImpersonationGrantDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const ended = await platformAdmin.useCases.endImpersonation.execute({ sessionId }, ctx);
    if (!ended.ok) return ended;
    const token = await readImpersonationToken();
    if (token !== null) {
      const still = await platformAdmin.useCases.validateImpersonationToken.execute({ token }, ctx);
      if (!still.ok) await clearImpersonationToken();
    }
    refresh();
    return ended;
  },
  { name: 'admin.endImpersonation' },
);

/**
 * The banner's "end" button: ends the session behind this browser's cookie and drops the cookie,
 * whatever state the session was in (ended or expired sessions have nothing left to end).
 */
export const endCurrentImpersonation = defineAction(
  z.object({}),
  async (_input, context): AsyncResult<{ readonly ended: boolean }> => {
    const token = await readImpersonationToken();
    if (token === null) return ok({ ended: false });
    const { platformAdmin, ctx } = await adminActionScope(context);
    const ended = await platformAdmin.useCases.endImpersonation.execute({ token }, ctx);
    await clearImpersonationToken();
    refresh();
    return ok({ ended: ended.ok });
  },
  { name: 'admin.endCurrentImpersonation' },
);
