import { useRouter } from 'expo-router';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { audienceOf, organizationOf, routeForTarget, type DeepLinkTarget } from '../lib/deeplinks';
import { type AppMode } from '../lib/mode';
import { useAuth } from './AuthProvider';
import { useContainer } from './ContainerProvider';
import { useMode } from './ModeProvider';

export type OpenOutcome = 'opened' | 'sign-in-required' | 'not-a-member';

export interface DeepLinkContextValue {
  /**
   * Opens a target from a notification tap, a scanned code or an in-app link: switches mode (and
   * organization) when the target needs it, then navigates once the guarded routes allow it.
   */
  readonly open: (target: DeepLinkTarget, source: 'notification' | 'scan' | 'link') => OpenOutcome;
}

const DeepLinkContext = createContext<DeepLinkContextValue | null>(null);

function requiredMode(target: DeepLinkTarget): AppMode | null {
  const audience = audienceOf(target);
  return audience === 'public' ? null : audience;
}

export function DeepLinkProvider({ children }: { readonly children: ReactNode }) {
  const container = useContainer();
  const router = useRouter();
  const { status } = useAuth();
  const mode = useMode();
  const pending = useRef<DeepLinkTarget | null>(null);
  const [queued, setQueued] = useState(0);
  const { switchMode } = mode;

  const open = useCallback(
    (target: DeepLinkTarget, source: 'notification' | 'scan' | 'link'): OpenOutcome => {
      const needed = requiredMode(target);
      if (needed !== null && status !== 'signedIn') return 'sign-in-required';
      const organizationId = organizationOf(target);
      if (
        organizationId !== null &&
        !mode.organizations.some((organization) => organization.organizationId === organizationId)
      ) {
        return 'not-a-member';
      }
      if (needed === 'business' && organizationId !== null) {
        if (mode.mode !== 'business' || mode.organization?.organizationId !== organizationId) {
          void switchMode('business', organizationId);
        }
      } else if (needed === 'customer' && mode.mode !== 'customer') {
        void switchMode('customer');
      }
      container.analytics.track(
        source === 'notification' ? 'notification_opened' : 'deep_link_opened',
        {
          target: target.kind,
        },
      );
      pending.current = target;
      setQueued((count) => count + 1);
      return 'opened';
    },
    [container, mode.mode, mode.organization, mode.organizations, status, switchMode],
  );

  // Navigate only after the mode switch has rendered: until then the target's route group is still
  // guarded by Stack.Protected and the router would redirect away from it.
  useEffect(() => {
    const target = pending.current;
    if (target === null || !mode.ready) return;
    const needed = requiredMode(target);
    const organizationId = organizationOf(target);
    const modeReady =
      needed === null ||
      (needed === mode.mode &&
        (organizationId === null || mode.organization?.organizationId === organizationId));
    if (!modeReady) return;
    pending.current = null;
    router.push(routeForTarget(target));
  }, [queued, mode.mode, mode.organization, mode.ready, router]);

  const value = useMemo<DeepLinkContextValue>(() => ({ open }), [open]);
  return <DeepLinkContext value={value}>{children}</DeepLinkContext>;
}

export function useDeepLinks(): DeepLinkContextValue {
  const value = use(DeepLinkContext);
  if (value === null) throw new Error('useDeepLinks must be used inside <DeepLinkProvider>');
  return value;
}
