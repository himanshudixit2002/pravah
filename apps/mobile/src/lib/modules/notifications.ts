import {
  GetPreferencesQuery,
  ListInboxQuery,
  MarkAllReadUseCase,
  MarkReadUseCase,
  RegisterPushTokenUseCase,
  SupabaseNotificationRepository,
  SupabasePreferenceRepository,
  SupabasePushTokenRepository,
  UnreadCountQuery,
  UnregisterPushTokenUseCase,
  UpdatePreferencesUseCase,
  asSupabaseLike,
  type NotificationRepository,
  type PreferenceRepository,
  type PushTokenRepository,
} from '@pravah/notifications';
import { type IdGenerator } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * notifications as a signed-in person uses it: their push token, inbox and preferences. Fan-out,
 * delivery and receipts run in the worker with the service role (`createSupabaseNotifications`
 * there wires the Expo push sender); the device only reads and marks its own rows under RLS.
 */
export interface NotificationsAdapters {
  readonly pushTokens: PushTokenRepository;
  readonly notifications: NotificationRepository;
  readonly preferences: PreferenceRepository;
  readonly ids: IdGenerator;
}

export interface NotificationsWiring {
  readonly registerPushToken: RegisterPushTokenUseCase;
  readonly unregisterPushToken: UnregisterPushTokenUseCase;
  readonly listInbox: ListInboxQuery;
  readonly unreadCount: UnreadCountQuery;
  readonly markRead: MarkReadUseCase;
  readonly markAllRead: MarkAllReadUseCase;
  readonly getPreferences: GetPreferencesQuery;
  readonly updatePreferences: UpdatePreferencesUseCase;
}

export function wireNotifications(adapters: NotificationsAdapters): NotificationsWiring {
  const { pushTokens, notifications, preferences, ids } = adapters;
  return {
    registerPushToken: new RegisterPushTokenUseCase({ pushTokens, ids }),
    unregisterPushToken: new UnregisterPushTokenUseCase({ pushTokens }),
    listInbox: new ListInboxQuery({ notifications }),
    unreadCount: new UnreadCountQuery({ notifications }),
    markRead: new MarkReadUseCase({ notifications }),
    markAllRead: new MarkAllReadUseCase({ notifications }),
    getPreferences: new GetPreferencesQuery({ preferences }),
    updatePreferences: new UpdatePreferencesUseCase({ preferences }),
  };
}

export function supabaseNotificationsAdapters(options: {
  readonly client: SupabaseClient;
  readonly ids: IdGenerator;
}): NotificationsAdapters {
  const db = asSupabaseLike(options.client);
  return {
    pushTokens: new SupabasePushTokenRepository(db),
    notifications: new SupabaseNotificationRepository(db),
    preferences: new SupabasePreferenceRepository(db),
    ids: options.ids,
  };
}
