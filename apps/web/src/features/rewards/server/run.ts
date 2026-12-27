import 'server-only';
import { defineError, err, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { type ActionContext } from '@/server/action';
import { type Container } from '@/server/container';
import { type PlanAware } from '../model/plan-aware';
import { planAware } from './plan-aware';
import { getRewardsSource, type RewardsSource } from './rewards-source';

/** Failures of the growth screens themselves (module failures keep their own codes). */
export const GrowthErrors = {
  ModuleNotConnected: defineError(
    'GROWTH_MODULE_NOT_CONNECTED',
    'This part of the growth tools is not connected yet',
  ),
};

/** Every growth action names the organization in the URL; the member is resolved from it. */
export const OrgSlugSchema = z.string().min(1).max(60);

export interface ActionScope {
  readonly ctx: ActorContext;
  readonly container: Container;
}

/**
 * Resolves the member of `orgSlug` (404 for anyone else) and runs a rewards operation as them. A
 * successful write refreshes the current route, so Server Components show the new state.
 */
export async function runRewards<T>(
  orgSlug: string,
  context: ActionContext,
  run: (rewards: RewardsSource, scope: ActionScope) => AsyncResult<T>,
  options: { readonly refresh?: boolean } = {},
): AsyncResult<T> {
  const [actor, container, rewards] = await Promise.all([
    context.orgActor(orgSlug),
    context.container(),
    getRewardsSource(),
  ]);
  if (!rewards) return err(GrowthErrors.ModuleNotConnected({ module: 'rewards' }));
  const result = await run(rewards, { ctx: actor.ctx, container });
  if (result.ok && options.refresh !== false) refresh();
  return result;
}

/** `runRewards` for writes the plan may refuse: a refusal comes back as an upgrade offer. */
export async function runRewardsPlanAware<T>(
  orgSlug: string,
  context: ActionContext,
  run: (rewards: RewardsSource, scope: ActionScope) => AsyncResult<T>,
): AsyncResult<PlanAware<T>> {
  const [actor, container, rewards] = await Promise.all([
    context.orgActor(orgSlug),
    context.container(),
    getRewardsSource(),
  ]);
  if (!rewards) return err(GrowthErrors.ModuleNotConnected({ module: 'rewards' }));
  const result = await run(rewards, { ctx: actor.ctx, container });
  if (result.ok) refresh();
  return planAware(result, container, actor.ctx);
}
