import {
  systemClock,
  type Clock,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Env } from '../env';
import { MockAnalytics, type AnalyticsPort } from './analytics';
import { ExpoCryptoIdGenerator, ExpoCryptoRandomnessSource } from './crypto';
import { createDeepLinkConfig, type DeepLinkConfig } from './deeplinks';
import { createAppHaptics, type AppHaptics } from './haptics';
import { asyncKeyValueStorage, type KeyValueStorage } from './key-value-storage';
import {
  AppLogger,
  ConsoleSink,
  LoggerErrorReporter,
  RingBufferSink,
  type ErrorReporter,
} from './logger';
import { wireSupabaseBillingPlans, type BillingPlansWiring } from './modules/billing-plans';
import { wireSupabaseCatalog, type CatalogWiring } from './modules/catalog';
import {
  supabaseIdentityAdapters,
  wireIdentityAccess,
  type IdentityAccessWiring,
} from './modules/identity-access';
import {
  supabaseNotificationsAdapters,
  wireNotifications,
  type NotificationsWiring,
} from './modules/notifications';
import { wireSupabaseOrganizations, type OrganizationsWiring } from './modules/organizations';
import { SupabaseRealtimeSource, type RealtimeSource } from './realtime';
import { bindAuthAutoRefresh, createSecureSessionStorage, createSupabaseClient } from './supabase';

/**
 * The composition root: every adapter the app uses is created here, once, and screens reach the
 * use cases through `useContainer()`. Workspace modules are wired with their Supabase adapters
 * (the signed-in user's RLS session) and external services with mock adapters until their keys
 * exist. See README "Wiring status" for which modules are wired and why.
 */

/** Auth state changes from the provider (sign-in, refresh, sign-out); the AuthProvider listens. */
export interface AuthEventSource {
  subscribe(listener: () => void): () => void;
}

export interface AppContainer {
  readonly env: Env;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  readonly logger: Logger;
  readonly logBuffer: RingBufferSink;
  readonly errorReporter: ErrorReporter;
  readonly analytics: AnalyticsPort;
  readonly haptics: AppHaptics;
  readonly storage: KeyValueStorage;
  readonly deepLinks: DeepLinkConfig;
  readonly realtime: RealtimeSource;
  readonly authEvents: AuthEventSource;
  readonly identity: IdentityAccessWiring;
  readonly organizations: OrganizationsWiring;
  readonly billing: BillingPlansWiring;
  readonly notifications: NotificationsWiring;
  readonly catalog: CatalogWiring;
}

function supabaseAuthEvents(client: SupabaseClient): AuthEventSource {
  return {
    subscribe(listener) {
      const { data } = client.auth.onAuthStateChange(() => {
        listener();
      });
      return () => {
        data.subscription.unsubscribe();
      };
    },
  };
}

/** The production container: Supabase for data and auth, mocks for services without keys. */
export function createAppContainer(env: Env): AppContainer {
  const clock = systemClock;
  const ids = new ExpoCryptoIdGenerator();
  const random = new ExpoCryptoRandomnessSource();
  const logBuffer = new RingBufferSink();
  const logger = new AppLogger(new ConsoleSink(logBuffer), { app: 'mobile' });
  const supabase = createSupabaseClient({
    url: env.EXPO_PUBLIC_SUPABASE_URL,
    anonKey: env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    storage: createSecureSessionStorage(),
  });
  // The container lives as long as the process, so the foreground-only refresh is never unbound.
  bindAuthAutoRefresh(supabase.auth);
  const billing = wireSupabaseBillingPlans({ client: supabase, clock, logger });

  return {
    env,
    clock,
    ids,
    random,
    logger,
    logBuffer,
    errorReporter: new LoggerErrorReporter(logger, () => logBuffer.snapshot()),
    analytics: new MockAnalytics(logger),
    haptics: createAppHaptics(),
    storage: asyncKeyValueStorage,
    deepLinks: createDeepLinkConfig(env.EXPO_PUBLIC_APP_URL),
    realtime: new SupabaseRealtimeSource(supabase),
    authEvents: supabaseAuthEvents(supabase),
    identity: wireIdentityAccess(supabaseIdentityAdapters({ client: supabase, clock, ids })),
    organizations: wireSupabaseOrganizations({
      client: supabase,
      entitlements: billing.entitlements,
      clock,
      ids,
      random,
    }),
    billing,
    notifications: wireNotifications(supabaseNotificationsAdapters({ client: supabase, ids })),
    catalog: wireSupabaseCatalog({ client: supabase, ids, entitlements: billing.entitlements }),
  };
}
