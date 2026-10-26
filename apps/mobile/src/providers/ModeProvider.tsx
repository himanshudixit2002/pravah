import { asId, type ActorContext } from '@pravah/kernel';
import { type OrganizationSummaryDto, type ResolvedMembership } from '@pravah/organizations';
import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { unwrapAsync } from '../lib/errors';
import {
  readModePreference,
  resolveMode,
  selectableOrganizations,
  writeModePreference,
  type AppMode,
  type ModePreference,
} from '../lib/mode';
import { toMembershipSnapshot } from '../lib/modules/organizations';
import { queryKeys } from '../lib/query-keys';
import { createActorContext } from '../lib/session';
import { useAuth } from './AuthProvider';
import { useContainer } from './ContainerProvider';

export interface ModeContextValue {
  /** False until the saved choice and (for business mode) the memberships are known. */
  readonly ready: boolean;
  readonly mode: AppMode;
  readonly organization: OrganizationSummaryDto | null;
  readonly organizations: readonly OrganizationSummaryDto[];
  readonly organizationsStatus: 'pending' | 'error' | 'success';
  readonly membership: ResolvedMembership | null;
  readonly businessAvailable: boolean;
  readonly switchMode: (mode: AppMode, organizationId?: string) => Promise<void>;
  /**
   * The context for use cases on the current screen: the organization membership in business
   * mode, the person alone in customer mode.
   */
  readonly actorContext: () => ActorContext;
}

const ModeContext = createContext<ModeContextValue | null>(null);

/**
 * Customer or business mode and the active organization. The organizations list comes from
 * organizations' `listMyOrganizations` (cached for offline launches); the membership of the active
 * organization feeds `buildActorContext`, so business use cases carry the right permissions.
 */
export function ModeProvider({ children }: { readonly children: ReactNode }) {
  const container = useContainer();
  const { status, session, personalContext } = useAuth();
  const [preference, setPreference] = useState<ModePreference | null>(null);
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const userId = session?.user.id ?? null;
  const signedIn = status === 'signedIn' && userId !== null;

  useEffect(() => {
    let active = true;
    void readModePreference(container.storage).then((stored) => {
      if (!active) return;
      setPreference(stored);
      setPreferenceLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [container, userId]);

  const organizationsQuery = useQuery({
    queryKey: queryKeys.organizations.mine(userId ?? 'anonymous'),
    queryFn: () =>
      unwrapAsync(container.organizations.queries.listMyOrganizations.execute(personalContext())),
    enabled: signedIn,
  });
  const organizations = useMemo(
    () => selectableOrganizations(organizationsQuery.data ?? []),
    [organizationsQuery.data],
  );
  const resolved = resolveMode(preference, organizations);
  const organizationId = resolved.organization?.organizationId ?? null;

  const membershipQuery = useQuery({
    queryKey: queryKeys.organizations.membership(userId ?? 'anonymous', organizationId ?? 'none'),
    queryFn: () =>
      unwrapAsync(
        container.organizations.queries.resolveMembership.execute(
          asId<'UserId'>(userId ?? ''),
          asId<'OrganizationId'>(organizationId ?? ''),
        ),
      ),
    enabled: signedIn && resolved.mode === 'business' && organizationId !== null,
  });
  const membership = membershipQuery.data ?? null;

  const switchMode = useCallback(
    async (mode: AppMode, nextOrganizationId?: string) => {
      const next: ModePreference = {
        mode,
        organizationId:
          mode === 'business'
            ? (nextOrganizationId ?? organizationId ?? organizations[0]?.organizationId ?? null)
            : (preference?.organizationId ?? null),
      };
      setPreference(next);
      await writeModePreference(container.storage, next);
      container.haptics.play('modeSwitched');
      if (mode !== resolved.mode) container.analytics.track('mode_switched', { mode });
      else container.analytics.track('organization_switched', {});
    },
    [container, organizationId, organizations, preference, resolved.mode],
  );

  // A remembered business choice waits for the memberships (from cache when offline) so the app
  // does not open in customer mode and jump; customer mode needs nothing else.
  const ready =
    status !== 'loading' &&
    preferenceLoaded &&
    (!signedIn || preference?.mode !== 'business' || organizationsQuery.status !== 'pending');

  const actorContext = useCallback((): ActorContext => {
    if (resolved.mode === 'business' && organizationId !== null && membership !== null) {
      return createActorContext(container, {
        session,
        membership: toMembershipSnapshot(asId<'OrganizationId'>(organizationId), membership),
      });
    }
    return personalContext();
  }, [container, membership, organizationId, personalContext, resolved.mode, session]);

  const value = useMemo<ModeContextValue>(
    () => ({
      ready,
      mode: signedIn ? resolved.mode : 'customer',
      organization: signedIn ? resolved.organization : null,
      organizations,
      organizationsStatus: organizationsQuery.status,
      membership,
      businessAvailable: organizations.length > 0,
      switchMode,
      actorContext,
    }),
    [
      actorContext,
      membership,
      organizations,
      organizationsQuery.status,
      ready,
      resolved.mode,
      resolved.organization,
      signedIn,
      switchMode,
    ],
  );

  return <ModeContext value={value}>{children}</ModeContext>;
}

export function useMode(): ModeContextValue {
  const value = use(ModeContext);
  if (value === null) throw new Error('useMode must be used inside <ModeProvider>');
  return value;
}
