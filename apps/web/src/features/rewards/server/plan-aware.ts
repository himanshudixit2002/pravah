import 'server-only';
import { type EntitlementTargetDto } from '@pravah/billing-plans';
import {
  FEATURE_KEYS,
  LIMIT_KEYS,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type FeatureKey,
  type LimitKey,
  type Result,
} from '@pravah/kernel';
import { type Container } from '@/server/container';
import { type PlanAware } from '../model/plan-aware';

function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && (FEATURE_KEYS as readonly string[]).includes(value);
}

function isLimitKey(value: unknown): value is LimitKey {
  return typeof value === 'string' && (LIMIT_KEYS as readonly string[]).includes(value);
}

/** The plan target a domain error names (`FEATURE_NOT_IN_PLAN`, `LIMIT_EXCEEDED`), if any. */
export function planTargetOf(error: DomainError): EntitlementTargetDto | null {
  if (error.code === 'FEATURE_NOT_IN_PLAN' && isFeatureKey(error.details.feature)) {
    return { kind: 'feature', feature: error.details.feature };
  }
  if (error.code === 'LIMIT_EXCEEDED' && isLimitKey(error.details.limit)) {
    return { kind: 'limit', limit: error.details.limit, needed: 1 };
  }
  return null;
}

/**
 * A mutation's result, with the plan's refusal turned into an upgrade offer: when the use case says
 * the plan lacks a feature or a limit is reached, the cheapest plan that unlocks it is loaded right
 * away so the screen shows the upgrade prompt at that exact moment, never a dead end.
 */
export async function planAware<T>(
  result: Result<T, DomainError>,
  container: Container,
  ctx: ActorContext,
): AsyncResult<PlanAware<T>> {
  if (result.ok) return ok({ kind: 'done', value: result.value });
  const target = planTargetOf(result.error);
  if (target === null) return result;
  const prompt = await container.billing.getUpgradePrompt.execute(target, ctx);
  return ok({ kind: 'upgrade', target, prompt: prompt.ok ? prompt.value : null });
}
