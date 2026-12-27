import { asId, type FeatureKey } from '@pravah/kernel';
import type { Metadata } from 'next';
import { DashboardShell } from '@/components/dashboard/dashboard-shell';
import { PlanBadge } from '@/components/dashboard/plan-badge';
import { QueryProvider } from '@/components/providers/query-provider';
import { INBOX_QUERY_KEY } from '@/components/notifications/inbox-types';
import { HydrateQueries, getServerQueryClient } from '@/lib/query/server';
import { featuresUsedBy } from '@/navigation/access';
import { DASHBOARD_CREATE_ACTIONS, DASHBOARD_ITEMS } from '@/navigation/dashboard';
import { requireOrgActor } from '@/server/actor';
import { getSelectedBranchId } from '@/server/branch-selection';
import { getContainer } from '@/server/container';
import { loadInbox } from '@/server/notifications';

export async function generateMetadata({
  params,
}: LayoutProps<'/app/[orgSlug]'>): Promise<Metadata> {
  const { orgSlug } = await params;
  const actor = await requireOrgActor(orgSlug);
  return { title: actor.organization.displayName, robots: { index: false, follow: false } };
}

const NAV_FEATURES: readonly FeatureKey[] = featuresUsedBy([
  ...DASHBOARD_ITEMS,
  ...DASHBOARD_CREATE_ACTIONS,
]);

/**
 * The business dashboard for one organization. Everything the frame needs is loaded in parallel:
 * memberships (switcher), branches, the subscription (plan badge), the plan features the sidebar
 * gates on, and the first inbox page (prefetched into TanStack Query for the bell).
 */
export default async function OrganizationLayout({
  children,
  params,
}: LayoutProps<'/app/[orgSlug]'>) {
  const { orgSlug } = await params;
  const [actor, container] = await Promise.all([requireOrgActor(orgSlug), getContainer()]);
  const { organizations, billing, platform } = container;
  const organizationId = asId<'OrganizationId'>(actor.organization.id);
  const queryClient = getServerQueryClient();

  const [memberships, branches, subscription, features] = await Promise.all([
    organizations.queries.listMyOrganizations.execute(actor.ctx),
    organizations.queries.listBranches.execute(actor.ctx),
    billing.getSubscription.execute({}, actor.ctx),
    Promise.all(
      NAV_FEATURES.map(
        async (feature) =>
          [feature, await billing.entitlements.can(organizationId, feature)] as const,
      ),
    ),
    queryClient.prefetchQuery({
      queryKey: INBOX_QUERY_KEY,
      queryFn: async () => {
        const inbox = await loadInbox(container, actor.ctx);
        if (!inbox.ok) throw new Error(inbox.error.code);
        return inbox.value;
      },
    }),
  ]);
  if (!memberships.ok) throw new Error(`memberships failed: ${memberships.error.code}`);
  if (!branches.ok) throw new Error(`branches failed: ${branches.error.code}`);
  if (!subscription.ok) {
    platform.logger.warn('subscription unavailable for plan badge', {
      code: subscription.error.code,
    });
  }

  const branchIds = branches.value.map((branch) => branch.id);
  const selectedBranchId = await getSelectedBranchId(actor.organization.id, branchIds);
  const session = actor.session;
  const permissions = actor.membership.permissions;
  const canManageBilling = permissions === '*' || permissions.includes('billing.manage');

  return (
    <QueryProvider>
      <HydrateQueries client={queryClient}>
        <DashboardShell
          orgSlug={orgSlug}
          access={{ permissions, features: Object.fromEntries(features) }}
          organizations={memberships.value.map((org) => ({
            slug: org.slug,
            name: org.displayName,
            roleKey: org.roleKey,
          }))}
          organizationSlugs={Object.fromEntries(
            memberships.value.map((org) => [org.organizationId, org.slug]),
          )}
          branches={branches.value.map((branch) => ({ id: branch.id, name: branch.name }))}
          selectedBranchId={selectedBranchId}
          identifier={session.user.email ?? session.user.phone ?? ''}
          isPlatformAdmin={actor.isPlatformAdmin}
          showAccountant={memberships.value.some((org) => org.roleKey === 'accountant')}
          planBadge={
            <PlanBadge
              orgSlug={orgSlug}
              view={subscription.ok ? subscription.value : null}
              timeZone={actor.organization.timezone}
              linkToBilling={canManageBilling}
            />
          }
        >
          {children}
        </DashboardShell>
      </HydrateQueries>
    </QueryProvider>
  );
}
