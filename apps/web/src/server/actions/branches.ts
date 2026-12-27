'use server';

import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { cookies } from 'next/headers';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '../action';
import { BRANCH_COOKIE_MAX_AGE_SECONDS, branchCookieName } from '../branch-selection';

/**
 * Remembers which branch the member is looking at (null = all branches) and refreshes the page.
 * Only branches the member can see (organizations' `ListBranches`, filtered by branch scope) are
 * accepted.
 */
export const selectBranch = defineAction(
  z.object({ orgSlug: z.string().min(1).max(60), branchId: z.uuid().nullable() }),
  async (
    { orgSlug, branchId },
    { orgActor, container },
  ): AsyncResult<{ branchId: string | null }> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const store = await cookies();
    const name = branchCookieName(actor.organization.id);
    if (branchId === null) {
      store.delete(name);
      refresh();
      return ok({ branchId });
    }
    const branches = await organizations.queries.listBranches.execute(actor.ctx);
    if (!branches.ok) return branches;
    if (!branches.value.some((branch) => branch.id === branchId)) {
      return err(CommonErrors.NotFound({ field: 'branchId' }));
    }
    store.set(name, branchId, {
      path: '/',
      sameSite: 'lax',
      httpOnly: true,
      maxAge: BRANCH_COOKIE_MAX_AGE_SECONDS,
    });
    refresh();
    return ok({ branchId });
  },
  { name: 'selectBranch' },
);
