import {
  asSupabaseLike,
  createSupabaseNotifications,
  ExpoPushSender,
  MockEmailSender,
  MockPushSender,
  MockSmsSender,
  MockWhatsAppSender,
  type EmailSender,
  type NotificationsModule,
  type PushSender,
  type SmsSender,
  type WhatsAppSender,
} from '@pravah/notifications';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type AppEnv } from '@/env-schema';
import { type Platform } from '../platform';

export interface MessagingAdapters {
  readonly push: PushSender;
  readonly email: EmailSender;
  readonly sms: SmsSender;
  readonly whatsapp: WhatsAppSender;
}

/**
 * Channel adapters chosen by environment: `PUSH_PROVIDER=expo` sends through Expo Push; every
 * other channel has only a mock today (real email/SMS providers and WhatsApp Business are
 * "designed now, built later" adapters of the notifications module). Mocks are created per
 * request so their in-memory records never accumulate in a long-running server.
 */
export function createMessagingAdapters(
  env: Pick<AppEnv, 'PUSH_PROVIDER' | 'EXPO_ACCESS_TOKEN'>,
  platform: Platform,
): MessagingAdapters {
  const push =
    env.PUSH_PROVIDER === 'expo'
      ? new ExpoPushSender({
          fetch: (url, init) => fetch(url, init),
          logger: platform.logger,
          ...(env.EXPO_ACCESS_TOKEN ? { accessToken: env.EXPO_ACCESS_TOKEN } : {}),
        })
      : new MockPushSender();
  return {
    push,
    email: new MockEmailSender(),
    sms: new MockSmsSender(),
    whatsapp: new MockWhatsAppSender(),
  };
}

/**
 * notifications on the user client: the inbox, unread count, preferences and push-token registry
 * are the signed-in user's rows under RLS. Sending (dispatcher, digests, receipts) runs in the
 * event worker with the service role; the web app wires it for completeness of the module.
 */
export function wireNotifications(
  client: SupabaseClient,
  platform: Platform,
  messaging: MessagingAdapters,
): NotificationsModule {
  return createSupabaseNotifications({
    client: asSupabaseLike(client),
    ...messaging,
    clock: platform.clock,
    ids: platform.ids,
    logger: platform.logger,
  });
}
