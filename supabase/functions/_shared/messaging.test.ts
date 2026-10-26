import { ExpoPushSender, MockEmailSender, MockPushSender } from '@pravah/notifications';
import { noopLogger } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createMessagingAdapters } from './messaging';

const mocks = {
  EXPO_ACCESS_TOKEN: undefined,
  EMAIL_PROVIDER: 'mock',
  SMS_PROVIDER: 'mock',
  WHATSAPP_PROVIDER: 'mock',
} as const;

describe('createMessagingAdapters', () => {
  it('uses the mock push sender unless Expo is selected, like the web root', () => {
    const adapters = createMessagingAdapters({ ...mocks, PUSH_PROVIDER: 'mock' }, noopLogger);
    expect(adapters.push).toBeInstanceOf(MockPushSender);
    expect(adapters.email).toBeInstanceOf(MockEmailSender);
  });

  it('sends push through Expo when PUSH_PROVIDER=expo, with the access token', async () => {
    const requests: { url: string; authorization: string | null }[] = [];
    const adapters = createMessagingAdapters(
      { ...mocks, PUSH_PROVIDER: 'expo', EXPO_ACCESS_TOKEN: 'expo-token' },
      noopLogger,
      (url, init) => {
        requests.push({ url, authorization: new Headers(init.headers).get('authorization') });
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket-1' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      },
    );
    expect(adapters.push).toBeInstanceOf(ExpoPushSender);
    await adapters.push.send([
      {
        to: 'ExponentPushToken[abcdefghijklmnopqrstuv]',
        title: 'Hi',
        body: 'There',
        data: {},
        priority: 'default',
        channelId: 'default',
        ttlSeconds: 3600,
      },
    ]);
    expect(requests).toEqual([
      { url: 'https://exp.host/--/api/v2/push/send', authorization: 'Bearer expo-token' },
    ]);
  });
});
