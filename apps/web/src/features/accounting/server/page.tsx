import 'server-only';
import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { loadFinanceContext, type FinanceContext, type FinanceFeature } from './scope';

/**
 * The finance context of a page whose readers need `ledger.view` (accounting) or `report.view`
 * (reports, GST): members without it get a 404, like the registry catch-all, so the page never
 * reveals that the section exists for them.
 */
export async function requireFinancePage(
  orgSlug: string,
  access: 'ledger' | 'reports' | 'gst' = 'ledger',
): Promise<FinanceContext> {
  const context = await loadFinanceContext(orgSlug);
  const allowed =
    access === 'ledger'
      ? context.can.view || context.actor.isPlatformAdmin
      : access === 'reports'
        ? context.can.reportView || context.can.view
        : context.can.view || context.can.reportView;
  if (!allowed) notFound();
  return context;
}

/** Renders `children` when the plan includes the feature, else the upgrade prompt for it. */
export function PlanGate({
  context,
  feature,
  children,
}: {
  readonly context: FinanceContext;
  readonly feature: FinanceFeature;
  readonly children: ReactNode;
}) {
  if (context.features[feature]) return children;
  return <UpgradePrompt orgSlug={context.orgSlug} target={{ kind: 'feature', feature }} />;
}
