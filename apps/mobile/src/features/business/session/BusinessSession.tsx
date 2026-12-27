import { type ActorContext, asId } from '@pravah/kernel';
import {
  type BranchDto,
  type OrganizationSummaryDto,
  type ResolvedMembership,
} from '@pravah/organizations';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { unwrapAsync } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useAuth } from '@/providers/AuthProvider';
import { useContainer } from '@/providers/ContainerProvider';
import { useMode } from '@/providers/ModeProvider';
import { clearBusinessStorage } from '../data/business-storage';
import { businessKeys } from '../data/query-keys';
import { chooseBranch, readPreferredBranch, writePreferredBranch } from './branch-preference';
import { membershipAllows, type BusinessPermission } from './permissions';

/** India first: what an organization without saved settings uses. */
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** One empty list for every render, so memoised values do not change while branches load. */
const NO_BRANCHES: readonly BranchDto[] = [];

export interface BusinessSessionValue {
  readonly userId: string;
  readonly organizationId: string;
  readonly organization: OrganizationSummaryDto;
  readonly membership: ResolvedMembership;
  /** Whether the member's role allows an action (the server checks again). */
  readonly can: (permission: BusinessPermission) => boolean;
  readonly branches: readonly BranchDto[];
  readonly branchesStatus: 'pending' | 'error' | 'success';
  /** The branch the counter works for: sales, cash close and stock adjustments use it. */
  readonly branch: BranchDto | null;
  readonly selectBranch: (branchId: string) => Promise<void>;
  /** The organization's timezone and currency, for dates and money. */
  readonly timezone: string;
  readonly currency: string;
  /** A fresh context per use-case call: the membership's permissions and branch scope. */
  readonly actorContext: () => ActorContext;
}

const BusinessSessionContext = createContext<BusinessSessionValue | null>(null);

/**
 * The organization business mode acts for, resolved once for every business screen: membership
 * (permissions, branch scope), organization settings and the branch the counter works for. Screens
 * below it never see a missing organization or membership; while they load, or when the person is
 * no longer an active member, this renders the loading or no-access screen instead.
 */
export function BusinessSessionProvider({ children }: { readonly children: ReactNode }) {
  const { t } = useTranslation();
  const container = useContainer();
  const queryClient = useQueryClient();
  const { session, addSignOutTask } = useAuth();
  const { organization, actorContext, switchMode } = useMode();
  const userId = session?.user.id ?? null;
  const organizationId = organization?.organizationId ?? null;

  useEffect(
    () => addSignOutTask(() => clearBusinessStorage(container.storage)),
    [addSignOutTask, container],
  );

  // The same query ModeProvider runs (shared cache entry): observed here for its status.
  const membershipQuery = useQuery({
    queryKey: queryKeys.organizations.membership(userId ?? 'anonymous', organizationId ?? 'none'),
    queryFn: () =>
      unwrapAsync(
        container.organizations.queries.resolveMembership.execute(
          asId<'UserId'>(userId ?? ''),
          asId<'OrganizationId'>(organizationId ?? ''),
        ),
      ),
    enabled: userId !== null && organizationId !== null,
  });
  const membership = membershipQuery.data ?? null;
  const active = membership?.status === 'active';
  const keyUser = userId ?? 'anonymous';
  const keyOrganization = organizationId ?? 'none';

  const organizationQuery = useQuery({
    queryKey: businessKeys.organization(keyUser, keyOrganization),
    queryFn: () =>
      unwrapAsync(container.organizations.queries.getOrganization.execute(actorContext())),
    enabled: active,
  });
  const branchesQuery = useQuery({
    queryKey: businessKeys.branches(keyUser, keyOrganization),
    queryFn: () =>
      unwrapAsync(container.organizations.queries.listBranches.execute(actorContext())),
    enabled: active,
  });
  const preferenceQuery = useQuery({
    queryKey: businessKeys.branchPreference(keyUser, keyOrganization),
    queryFn: () => readPreferredBranch(container.storage, keyUser, keyOrganization),
    enabled: active,
    meta: { persist: false },
  });

  const selectBranch = useCallback(
    async (branchId: string) => {
      queryClient.setQueryData(businessKeys.branchPreference(keyUser, keyOrganization), branchId);
      container.haptics.play('selectionChanged');
      await writePreferredBranch(container.storage, keyUser, keyOrganization, branchId);
    },
    [container, queryClient, keyUser, keyOrganization],
  );

  const branches = branchesQuery.data ?? NO_BRANCHES;
  const branch = chooseBranch(branches, preferenceQuery.data ?? null);
  const timezone = organizationQuery.data?.timezone ?? DEFAULT_TIMEZONE;
  const currency = organizationQuery.data?.currency ?? 'INR';

  const value = useMemo<BusinessSessionValue | null>(() => {
    if (userId === null || organization === null || membership === null || !active) return null;
    return {
      userId,
      organizationId: organization.organizationId,
      organization,
      membership,
      can: (permission) => membershipAllows(membership, permission),
      branches,
      branchesStatus: branchesQuery.status,
      branch,
      selectBranch,
      timezone,
      currency,
      actorContext,
    };
  }, [
    active,
    actorContext,
    branch,
    branches,
    branchesQuery.status,
    currency,
    membership,
    organization,
    selectBranch,
    timezone,
    userId,
  ]);

  if (value !== null) {
    return <BusinessSessionContext value={value}>{children}</BusinessSessionContext>;
  }
  if (membershipQuery.isError) {
    return (
      <Screen
        title={organization?.displayName ?? t('business.session.title')}
        state={{
          status: 'error',
          error: membershipQuery.error,
          onRetry: () => void membershipQuery.refetch(),
        }}
        testID="business-session-error"
      />
    );
  }
  if (membershipQuery.isPending || organization === null) {
    return <Screen title={t('business.session.title')} state={{ status: 'loading' }} />;
  }
  return (
    <Screen
      title={organization.displayName}
      state={{
        status: 'empty',
        title: t('business.session.noAccessTitle'),
        description: t(
          membership?.status === 'suspended'
            ? 'business.session.suspended'
            : 'business.session.notMember',
        ),
        action: {
          label: t('business.session.switchToCustomer'),
          onPress: () => void switchMode('customer'),
        },
      }}
      testID="business-session-no-access"
    />
  );
}

/** The active organization's session; only business screens (under the provider) call it. */
export function useBusinessSession(): BusinessSessionValue {
  const value = use(BusinessSessionContext);
  if (value === null) {
    throw new Error('useBusinessSession must be used inside <BusinessSessionProvider>');
  }
  return value;
}
