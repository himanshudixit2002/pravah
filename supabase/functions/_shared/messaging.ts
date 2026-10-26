import {
  ExpoPushSender,
  MockEmailSender,
  MockPushSender,
  MockSmsSender,
  MockWhatsAppSender,
  type EmailSender,
  type FetchLike,
  type PushSender,
  type SmsSender,
  type WhatsAppSender,
} from '@pravah/notifications';
import { type Logger } from '@pravah/kernel';
import { type BaseEnv } from './env';

export interface MessagingAdapters {
  readonly push: PushSender;
  readonly email: EmailSender;
  readonly sms: SmsSender;
  readonly whatsapp: WhatsAppSender;
}

type MessagingEnv = Pick<
  BaseEnv,
  'PUSH_PROVIDER' | 'EXPO_ACCESS_TOKEN' | 'EMAIL_PROVIDER' | 'SMS_PROVIDER' | 'WHATSAPP_PROVIDER'
>;

/**
 * Channel adapters chosen by environment, the same rule as the web composition root:
 * `PUSH_PROVIDER=expo` sends through Expo Push; email, SMS and WhatsApp have only mocks until the
 * notifications module's provider adapters exist (`TODO(later-email-provider)` and friends there).
 */
export function createMessagingAdapters(
  env: MessagingEnv,
  logger: Logger,
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
): MessagingAdapters {
  const push =
    env.PUSH_PROVIDER === 'expo'
      ? new ExpoPushSender({
          fetch: fetchImpl,
          logger,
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
