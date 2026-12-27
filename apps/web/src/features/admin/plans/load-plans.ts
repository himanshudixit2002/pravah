import 'server-only';
import { PLAN_CODE_PATTERN, type PlanDto } from '@pravah/billing-plans';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { loadAdminScope, valueOrFail } from '../server/scope';

/** Every plan, hidden ones included, in pricing-page order (read once per request). */
export const loadPlans = cache(async (): Promise<readonly PlanDto[]> => {
  const { container, ctx } = await loadAdminScope();
  const plans = valueOrFail(await container.billing.listPlans.execute({ includeHidden: true }, ctx));
  return [...plans].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
});

/** One plan to edit, by code (404 for an unknown or malformed code). */
export async function loadPlan(code: string): Promise<PlanDto> {
  if (!PLAN_CODE_PATTERN.test(code)) notFound();
  const plan = (await loadPlans()).find((candidate) => candidate.code === code);
  if (!plan) notFound();
  return plan;
}
