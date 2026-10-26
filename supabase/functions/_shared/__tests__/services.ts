import { createServiceClient } from '../container';
import { createMessagingAdapters } from '../messaging';
import { type WorkerServices } from '../modules/types';
import { testPlatform, type TestPlatform } from './support';

/**
 * Worker services over a real supabase-js client. Building modules makes no network call, so tests
 * can assemble every registration; anything that reaches the database fails fast on this port.
 */
export function testServices(): WorkerServices & { readonly platform: TestPlatform } {
  const platform = testPlatform();
  return {
    supabase: createServiceClient(
      { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key' },
      'corr-test-services',
    ),
    platform,
    messaging: createMessagingAdapters(
      {
        PUSH_PROVIDER: 'mock',
        EXPO_ACCESS_TOKEN: undefined,
        EMAIL_PROVIDER: 'mock',
        SMS_PROVIDER: 'mock',
        WHATSAPP_PROVIDER: 'mock',
      },
      platform.logger,
    ),
  };
}
