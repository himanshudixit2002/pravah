import { asId, hasPermission } from '@pravah/kernel';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PageShell } from '@/components/page-shell';
import { ComingSoon } from '@/components/states/coming-soon';
import { activeItemKey } from '@/navigation/access';
import {
  DASHBOARD_CREATE_ACTIONS,
  DASHBOARD_ITEMS,
  isKnownDashboardPath,
} from '@/navigation/dashboard';
import { requireOrgActor } from '@/server/actor';
import { getContainer } from '@/server/container';

type SectionProps = PageProps<'/app/[orgSlug]/[...section]'>;

/** The registered destination a path belongs to: a "create" action first, else a sidebar item. */
function resolve(section: readonly string[]) {
  const path = section.join('/');
  const create = DASHBOARD_CREATE_ACTIONS.find((action) => action.segment === path);
  if (create) return { kind: 'create' as const, item: create };
  const key = activeItemKey(DASHBOARD_ITEMS, path);
  const item = DASHBOARD_ITEMS.find((candidate) => candidate.key === key);
  return item ? { kind: 'item' as const, item } : null;
}

async function labelFor(section: readonly string[]): Promise<string | null> {
  const target = resolve(section);
  if (!target) return null;
  const t = await getTranslations('nav.dashboard');
  return target.kind === 'create' ? t(`create.${target.item.key}`) : t(`items.${target.item.key}`);
}

export async function generateMetadata({ params }: SectionProps): Promise<Metadata> {
  const { section } = await params;
  const label = await labelFor(section);
  return label ? { title: label } : {};
}

/**
 * Every registered dashboard destination that has no page yet. Permission and plan rules apply
 * as they will on the real page: no permission is a 404, a feature outside the plan shows the
 * upgrade prompt, everything else says the section is coming in this build. Real pages added by
 * the surface items take precedence over this catch-all.
 */
export default async function DashboardSectionPage({ params }: SectionProps) {
  const { orgSlug, section } = await params;
  const target = resolve(section);
  if (!isKnownDashboardPath(section) || !target) notFound();
  const [actor, container] = await Promise.all([requireOrgActor(orgSlug), getContainer()]);
  if (target.item.permission && !hasPermission(actor.ctx, target.item.permission)) notFound();
  const label = (await labelFor(section)) ?? '';
  const feature = target.item.feature;
  if (
    feature &&
    !(await container.billing.entitlements.can(asId(actor.organization.id), feature))
  ) {
    return (
      <PageShell title={label}>
        <UpgradePrompt orgSlug={orgSlug} target={{ kind: 'feature', feature }} />
      </PageShell>
    );
  }
  return (
    <PageShell title={label}>
      <ComingSoon page={label} />
    </PageShell>
  );
}
