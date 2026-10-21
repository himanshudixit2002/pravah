import { SequentialIdGenerator } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  notificationRepositoryContract,
  preferenceRepositoryContract,
  pushMessage,
  pushSenderContract,
  pushTokenRepositoryContract,
} from '../__contracts__';
import { MockEmailSender, MockPushSender, MockSmsSender, MockWhatsAppSender } from './mock-senders';
import { InMemoryNotificationStore } from './notification-store';
import { InMemoryPreferenceRepository } from './preference-repository';
import { InMemoryPushTokenRepository } from './push-token-repository';

describeContract(
  'NotificationRepository + DeliveryLog',
  () => {
    const store = new InMemoryNotificationStore(new SequentialIdGenerator());
    return { notifications: store, deliveries: store };
  },
  notificationRepositoryContract,
  'in-memory',
);

describeContract(
  'PushTokenRepository',
  () => new InMemoryPushTokenRepository(),
  pushTokenRepositoryContract,
  'in-memory',
);
describeContract(
  'PreferenceRepository',
  () => new InMemoryPreferenceRepository(),
  preferenceRepositoryContract,
  'in-memory',
);
describeContract('PushSender', () => new MockPushSender(), pushSenderContract, 'mock');

describe('mock senders', () => {
  it('script per-token errors, receipts and transport failures', async () => {
    const sender = new MockPushSender();
    sender.failToken('ExponentPushToken[dead]', 'DeviceNotRegistered', 'gone');
    const sent = await sender.send([
      pushMessage('ExponentPushToken[dead]'),
      pushMessage('ExponentPushToken[alive]'),
    ]);
    expect(sent.ok && sent.value).toEqual([
      {
        to: 'ExponentPushToken[dead]',
        status: 'error',
        error: 'DeviceNotRegistered',
        message: 'gone',
      },
      { to: 'ExponentPushToken[alive]', status: 'ok', id: 'mock-ticket-1' },
    ]);
    sender.setReceipt('mock-ticket-1', {
      id: 'mock-ticket-1',
      status: 'error',
      error: 'MessageTooBig',
      message: 'big',
    });
    const receipts = await sender.getReceipts(['mock-ticket-1']);
    expect(receipts.ok && receipts.value[0]).toMatchObject({
      status: 'error',
      error: 'MessageTooBig',
    });
    expect(sender.receiptRequests).toEqual([['mock-ticket-1']]);
    sender.failTransportOnce({
      kind: 'DomainError',
      code: 'X',
      message: 'down',
      details: {},
      cause: undefined,
      is: () => false,
      withDetails: () => ({}),
    } as never);
    const failed = await sender.send([pushMessage('ExponentPushToken[alive]')]);
    expect(failed.ok).toBe(false);
    const recovered = await sender.send([pushMessage('ExponentPushToken[alive]')]);
    expect(recovered.ok).toBe(true);
  });

  it('record text messages and fail on demand', async () => {
    const email = new MockEmailSender();
    const sms = new MockSmsSender();
    const whatsapp = new MockWhatsAppSender();
    expect(
      await email.send({ to: 'a@example.com', subject: 's', text: 't', deepLink: null }),
    ).toEqual({ ok: true, value: { providerMessageId: 'mock-email-1' } });
    expect(await sms.send({ to: '+919876543210', text: 't' })).toEqual({
      ok: true,
      value: { providerMessageId: 'mock-sms-1' },
    });
    expect(await whatsapp.send({ to: '+919876543210', text: 't' })).toEqual({
      ok: true,
      value: { providerMessageId: 'mock-whatsapp-1' },
    });
    expect(email.sent).toHaveLength(1);
    expect(sms.sent).toHaveLength(1);
    expect(whatsapp.sent).toHaveLength(1);
    expect([email.provider, sms.provider, whatsapp.provider]).toEqual([
      'mock-email',
      'mock-sms',
      'mock-whatsapp',
    ]);
    sms.failNext({
      kind: 'DomainError',
      code: 'X',
      message: 'down',
      details: {},
      cause: undefined,
      is: () => false,
      withDetails: () => ({}),
    } as never);
    expect((await sms.send({ to: '+919876543210', text: 't' })).ok).toBe(false);
    expect((await sms.send({ to: '+919876543210', text: 't' })).ok).toBe(true);
  });
});
