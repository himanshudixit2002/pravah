import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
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
import { useTranslation } from 'react-i18next';
import { readDeviceInfo } from '../lib/device';
import {
  PushRegistrar,
  configureNotificationHandling,
  expoPushApi,
  notificationIntentFromData,
  readPromptDismissedAt,
  recordPromptDismissed,
  shouldOfferPushPrompt,
  toPushPermission,
  type PushPermission,
} from '../lib/notifications';
import { queryKeys } from '../lib/query-keys';
import { useAuth } from './AuthProvider';
import { useContainer } from './ContainerProvider';
import { useDeepLinks } from './DeepLinkProvider';
import { useMode } from './ModeProvider';

export interface PushContextValue {
  /** Null until the OS answered. */
  readonly permission: PushPermission | null;
  /** Show the in-app explanation card (signed in, never asked, not dismissed recently). */
  readonly promptVisible: boolean;
  readonly requestPermission: () => Promise<PushPermission>;
  readonly dismissPrompt: () => Promise<void>;
}

const PushContext = createContext<PushContextValue | null>(null);

/**
 * Push on the device: Android channels and foreground behaviour, token registration while signed
 * in (and unregistration before sign-out), inbox refresh when a notification arrives, and taps
 * (warm or cold start) routed through the deep-link parser to the exact screen.
 */
export function NotificationsProvider({ children }: { readonly children: ReactNode }) {
  const container = useContainer();
  const { t } = useTranslation();
  const { status, personalContext, addSignOutTask } = useAuth();
  const { ready } = useMode();
  const { open } = useDeepLinks();
  const queryClient = useQueryClient();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [recentlyDismissed, setRecentlyDismissed] = useState(true);
  const handledResponses = useRef(new Set<string>());
  // The session object changes on every token refresh; reading it through a ref keeps the
  // registrar and the listeners from being rebuilt (and the token re-registered) each time.
  const actorContext = useRef(personalContext);
  useEffect(() => {
    actorContext.current = personalContext;
  }, [personalContext]);

  useEffect(() => {
    configureNotificationHandling({
      general: t('notifications.channelGeneral'),
      urgent: t('notifications.channelUrgent'),
    }).catch((error: unknown) => {
      container.errorReporter.capture(error, { during: 'notification channel setup' });
    });
  }, [container, t]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      expoPushApi.getPermissionsAsync(),
      readPromptDismissedAt(container.storage),
    ]).then(([snapshot, dismissedAt]) => {
      if (!active) return;
      const current = toPushPermission(snapshot);
      setPermission(current);
      setRecentlyDismissed(
        !shouldOfferPushPrompt({
          permission: 'undetermined',
          dismissedAt,
          now: container.clock.now().getTime(),
        }),
      );
    });
    return () => {
      active = false;
    };
  }, [container]);

  // Built on first use (from effects and handlers, never during render) and kept for the app's life.
  const registrarRef = useRef<PushRegistrar | null>(null);
  const registrar = useCallback((): PushRegistrar => {
    if (registrarRef.current === null) {
      const device = readDeviceInfo();
      registrarRef.current = new PushRegistrar({
        api: expoPushApi,
        projectId: container.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? null,
        platform: device.platform,
        deviceId: null,
        appVersion: device.appVersion,
        storage: container.storage,
        register: (input) =>
          container.notifications.registerPushToken.execute(input, actorContext.current()),
        unregister: (input) =>
          container.notifications.unregisterPushToken.execute(input, actorContext.current()),
        logger: container.logger,
      });
    }
    return registrarRef.current;
  }, [container]);

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    const instance = registrar();
    void instance.sync();
    const stopWatching = instance.watchTokenRotation();
    const removeTask = addSignOutTask(() => instance.unregister());
    return () => {
      stopWatching();
      removeTask();
    };
  }, [addSignOutTask, registrar, status]);

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
    });
    return () => {
      subscription.remove();
    };
  }, [queryClient]);

  // Taps wait for the session and mode so a cold start can open signed-in screens; each response
  // is handled once even though the launch response is also re-read on every rerun.
  useEffect(() => {
    if (status === 'loading' || !ready) return undefined;
    const handle = (response: Notifications.NotificationResponse) => {
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = response.notification.request.identifier;
      if (handledResponses.current.has(id)) return;
      handledResponses.current.add(id);
      const intent = notificationIntentFromData(
        response.notification.request.content.data,
        container.deepLinks,
      );
      if (intent.notificationId !== null && status === 'signedIn') {
        void container.notifications.markRead
          .execute({ ids: [intent.notificationId] }, actorContext.current())
          .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all }));
      }
      if (intent.target !== null) open(intent.target, 'notification');
    };
    const launchResponse = Notifications.getLastNotificationResponse();
    if (launchResponse !== null) handle(launchResponse);
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => {
      subscription.remove();
    };
  }, [container, open, queryClient, ready, status]);

  const requestPermission = useCallback(async (): Promise<PushPermission> => {
    container.analytics.track('push_permission_prompted', {});
    const next = toPushPermission(await expoPushApi.requestPermissionsAsync());
    setPermission(next);
    container.analytics.track('push_permission_result', { granted: next === 'granted' });
    if (next === 'granted') void registrar().sync();
    return next;
  }, [container, registrar]);

  const dismissPrompt = useCallback(async () => {
    setRecentlyDismissed(true);
    await recordPromptDismissed(container.storage, container.clock.now().getTime());
  }, [container]);

  const value = useMemo<PushContextValue>(
    () => ({
      permission,
      promptVisible: status === 'signedIn' && permission === 'undetermined' && !recentlyDismissed,
      requestPermission,
      dismissPrompt,
    }),
    [dismissPrompt, permission, recentlyDismissed, requestPermission, status],
  );

  return <PushContext value={value}>{children}</PushContext>;
}

export function usePush(): PushContextValue {
  const value = use(PushContext);
  if (value === null) throw new Error('usePush must be used inside <NotificationsProvider>');
  return value;
}
