'use server';

import { ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import type { PaletteSearchHit } from '@/components/command-palette/search-provider';
import { dashboardRecordHref } from '@/navigation/dashboard';
import { defineAction } from '../action';

const PALETTE_HIT_LIMIT = 8;

/**
 * The command palette's record search (reporting's `DashboardSearch`): invoices, customers,
 * products and campaigns of the organization, each kind only when the member may view it.
 */
export const searchDashboard = defineAction(
  z.object({ orgSlug: z.string().min(1).max(60), query: z.string().trim().min(2).max(100) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<readonly PaletteSearchHit[]> => {
    const [actor, { reporting }] = await Promise.all([orgActor(orgSlug), container()]);
    const found = await reporting.queries.dashboardSearch.execute(
      { q: query, limit: PALETTE_HIT_LIMIT },
      actor.ctx,
    );
    if (!found.ok) return found;
    return ok(
      found.value.hits.map((hit) => ({
        id: hit.id,
        kind: hit.kind,
        title: hit.title,
        subtitle: hit.subtitle ?? undefined,
        href: dashboardRecordHref(orgSlug, hit.kind, hit.id),
      })),
    );
  },
  { name: 'searchDashboard' },
);
