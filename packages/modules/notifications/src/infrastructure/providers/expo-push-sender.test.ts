import { MemoryLogger } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { EXPO_PUSH_TOKEN_PATTERN } from '../../domain/push-token';
import { pushMessage, pushSenderContract } from '../__contracts__';
import {
  EXPO_PUSH_RECEIPTS_URL,
  EXPO_PUSH_SEND_URL,
  ExpoPushSender,
  type FetchLike,
} from './expo-push-sender';
import {
  UnconfiguredEmailSender,
  UnconfiguredSmsSender,
  UnconfiguredWhatsAppSender,
} from './unconfigured-senders';

interface Request {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Behaves like exp.host: a ticket per message, errors for malformed tokens, receipts for known ids. */
function fakeExpo(
  options: { fail?: (token: string) => { error: string; message: string } | null } = {},
) {
  const requests: Request[] = [];
  const known = new Set<string>();
  let counter = 0;
  const fetch: FetchLike = (url, init) => {
    const body: unknown = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, body });
    if (url === EXPO_PUSH_SEND_URL) {
      const messages = body as { to: string }[];
      const data = messages.map((m) => {
        const scripted = options.fail?.(m.to);
        if (scripted)
          return { status: 'error', message: scripted.message, details: { error: scripted.error } };
        if (!EXPO_PUSH_TOKEN_PATTERN.test(m.to)) {
          return {
            status: 'error',
            message: `"${m.to}" is not a registered push notification recipient`,
            details: { error: 'DeviceNotRegistered' },
          };
        }
        counter += 1;
        const id = `expo-${counter}`;
        known.add(id);
        return { status: 'ok', id };
      });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data }) });
    }
    const { ids } = body as { ids: string[] };
    const data: Record<string, unknown> = {};
    for (const id of ids) if (known.has(id)) data[id] = { status: 'ok' };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data }) });
  };
  return { fetch, requests };
}

describeContract(
  'PushSender',
  () => new ExpoPushSender({ fetch: fakeExpo().fetch }),
  pushSenderContract,
  'expo (fake fetch)',
);

describe('ExpoPushSender', () => {
  it('batches sends in chunks of 100 and keeps ticket order', async () => {
    const expo = fakeExpo();
    const sender = new ExpoPushSender({ fetch: expo.fetch, accessToken: 'secret' });
    const messages = Array.from({ length: 250 }, (_, i) =>
      pushMessage(`ExponentPushToken[tok${i}]`, i),
    );
    const result = await sender.send(messages);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(250);
    expect(result.value.map((t) => t.to)).toEqual(messages.map((m) => m.to));
    expect(expo.requests.map((r) => (r.body as unknown[]).length)).toEqual([100, 100, 50]);
    expect(expo.requests[0]?.headers).toMatchObject({
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: 'Bearer secret',
    });
    const first = (expo.requests[0]?.body as Record<string, unknown>[])[0];
    expect(first).toEqual({
      to: 'ExponentPushToken[tok0]',
      title: 'Title 0',
      body: 'Body 0',
      data: { index: 0 },
      sound: 'default',
      priority: 'default',
      channelId: 'default',
      ttl: 3600,
    });
    expect(sender.provider).toBe('expo');
  });

  it('maps Expo error names onto domain codes', async () => {
    const expo = fakeExpo({
      fail: (token) =>
        token.includes('big')
          ? { error: 'MessageTooBig', message: 'too big' }
          : token.includes('weird')
            ? { error: 'SomethingNew', message: 'unknown error' }
            : null,
    });
    const sender = new ExpoPushSender({ fetch: expo.fetch });
    const result = await sender.send([
      pushMessage('ExponentPushToken[big]'),
      pushMessage('not-a-token'),
      pushMessage('ExponentPushToken[weird]'),
      pushMessage('ExponentPushToken[fine]'),
    ]);
    expect(result.ok && result.value).toEqual([
      { to: 'ExponentPushToken[big]', status: 'error', error: 'MessageTooBig', message: 'too big' },
      {
        to: 'not-a-token',
        status: 'error',
        error: 'DeviceNotRegistered',
        message: '"not-a-token" is not a registered push notification recipient',
      },
      {
        to: 'ExponentPushToken[weird]',
        status: 'error',
        error: 'Unknown',
        message: 'unknown error',
      },
      { to: 'ExponentPushToken[fine]', status: 'ok', id: 'expo-1' },
    ]);
  });

  it('fetches receipts in chunks of 300 and maps their errors', async () => {
    const requests: Request[] = [];
    const fetch: FetchLike = (url, init) => {
      const body = JSON.parse(init.body) as { ids: string[] };
      requests.push({ url, headers: init.headers, body });
      const data: Record<string, unknown> = {};
      for (const id of body.ids) {
        data[id] = id.endsWith('7')
          ? { status: 'error', message: 'device gone', details: { error: 'DeviceNotRegistered' } }
          : id.endsWith('9')
            ? { status: 'error', message: 'rate', details: { error: 'MessageRateExceeded' } }
            : { status: 'ok' };
      }
      delete data['t-0'];
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data }) });
    };
    const sender = new ExpoPushSender({ fetch });
    const ids = Array.from({ length: 650 }, (_, i) => `t-${i}`);
    const result = await sender.getReceipts(ids);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(requests.map((r) => r.url)).toEqual([
      EXPO_PUSH_RECEIPTS_URL,
      EXPO_PUSH_RECEIPTS_URL,
      EXPO_PUSH_RECEIPTS_URL,
    ]);
    expect(requests.map((r) => (r.body as { ids: string[] }).ids.length)).toEqual([300, 300, 50]);
    expect(result.value).toHaveLength(649);
    expect(result.value.find((r) => r.id === 't-7')).toEqual({
      id: 't-7',
      status: 'error',
      error: 'DeviceNotRegistered',
      message: 'device gone',
    });
    expect(result.value.find((r) => r.id === 't-9')).toEqual({
      id: 't-9',
      status: 'error',
      error: 'MessageRateExceeded',
      message: 'rate',
    });
    expect(result.value.find((r) => r.id === 't-1')).toEqual({ id: 't-1', status: 'ok' });
    expect(await sender.getReceipts([])).toEqual({ ok: true, value: [] });
  });

  it('returns errors for non-2xx responses, thrown fetches and malformed bodies', async () => {
    const logger = new MemoryLogger();
    const http500: FetchLike = () =>
      Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
    const failed = await new ExpoPushSender({ fetch: http500, logger }).send([
      pushMessage('ExponentPushToken[a]'),
    ]);
    expect(!failed.ok && failed.error.code).toBe('NOTIFICATION_PUSH_SEND_FAILED');
    expect(!failed.ok && failed.error.details).toEqual({ status: 500 });
    const thrown: FetchLike = () => Promise.reject(new Error('ECONNRESET'));
    const threw = await new ExpoPushSender({ fetch: thrown, logger }).send([
      pushMessage('ExponentPushToken[a]'),
    ]);
    expect(!threw.ok && threw.error.details).toEqual({ cause: 'ECONNRESET' });
    const receiptsDown = await new ExpoPushSender({ fetch: thrown, logger }).getReceipts(['x']);
    expect(!receiptsDown.ok && receiptsDown.error.code).toBe('NOTIFICATION_RECEIPT_FETCH_FAILED');
    const garbage: FetchLike = () =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: 'nope' }] }),
      });
    const noData = await new ExpoPushSender({ fetch: garbage }).send([
      pushMessage('ExponentPushToken[a]'),
    ]);
    expect(!noData.ok && noData.error.details).toMatchObject({ reason: 'unexpected response' });
    const shortData: FetchLike = () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data: [] }) });
    const mismatch = await new ExpoPushSender({ fetch: shortData }).send([
      pushMessage('ExponentPushToken[a]'),
    ]);
    expect(!mismatch.ok && mismatch.error.details).toMatchObject({
      reason: 'ticket count mismatch',
      expected: 1,
      received: 0,
    });
    const badReceipts: FetchLike = () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data: 'nope' }) });
    const unreadable = await new ExpoPushSender({ fetch: badReceipts }).getReceipts(['x']);
    expect(!unreadable.ok && unreadable.error.details).toEqual({ reason: 'unexpected response' });
    expect(logger.records.filter((r) => r.level === 'warn')).toHaveLength(3);
  });

  it('sends nothing for an empty batch', async () => {
    const expo = fakeExpo();
    const result = await new ExpoPushSender({ fetch: expo.fetch }).send([]);
    expect(result).toEqual({ ok: true, value: [] });
    expect(expo.requests).toHaveLength(0);
  });
});

describe('unconfigured senders', () => {
  it('refuse to send with ProviderNotConfigured', async () => {
    const email = await new UnconfiguredEmailSender().send({
      to: 'a@example.com',
      subject: 's',
      text: 't',
      deepLink: null,
    });
    const sms = await new UnconfiguredSmsSender().send({ to: '+919876543210', text: 't' });
    const whatsapp = await new UnconfiguredWhatsAppSender().send({
      to: '+919876543210',
      text: 't',
    });
    for (const [result, channel] of [
      [email, 'email'],
      [sms, 'sms'],
      [whatsapp, 'whatsapp'],
    ] as const) {
      expect(!result.ok && result.error.code).toBe('NOTIFICATION_PROVIDER_NOT_CONFIGURED');
      expect(!result.ok && result.error.details).toEqual({ channel });
    }
  });
});
