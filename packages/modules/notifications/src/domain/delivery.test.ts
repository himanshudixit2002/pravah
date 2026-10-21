import { asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DELIVERY_STATUSES,
  MAX_SEND_ATTEMPTS,
  canTransition,
  isDeliveryStatus,
  recordInvalidToken,
  recordReceipt,
  recordReceiptUnavailable,
  recordRejected,
  recordSendFailure,
  recordSent,
  retryDelivery,
  transition,
  type Delivery,
  type DeliveryEvent,
  type DeliveryStatus,
} from './delivery';

const EVENTS: DeliveryEvent[] = [
  'send_ok',
  'send_failed',
  'send_rejected',
  'token_invalid',
  'receipt_ok',
  'receipt_failed',
  'retry',
];
const now = new Date('2026-04-01T09:00:00.000Z');

function delivery(status: DeliveryStatus = 'queued', attempts = 0): Delivery {
  return {
    id: asId<'DeliveryId'>('00000000-0000-4000-8000-000000000001'),
    notificationId: asId<'NotificationId'>('00000000-0000-4000-8000-000000000002'),
    channel: 'push',
    provider: 'expo',
    recipient: 'ExponentPushToken[x]',
    providerMessageId: null,
    status,
    error: null,
    attempts,
    sentAt: null,
    receiptCheckedAt: null,
    createdAt: now,
  };
}

describe('delivery state machine', () => {
  it('has an explicit transition table', () => {
    expect(transition('queued', 'send_ok')).toEqual({ ok: true, value: 'sent' });
    expect(transition('queued', 'send_failed')).toEqual({ ok: true, value: 'queued' });
    expect(transition('queued', 'send_rejected')).toEqual({ ok: true, value: 'failed' });
    expect(transition('queued', 'token_invalid')).toEqual({ ok: true, value: 'invalid_token' });
    expect(transition('sent', 'receipt_ok')).toEqual({ ok: true, value: 'delivered' });
    expect(transition('sent', 'receipt_failed')).toEqual({ ok: true, value: 'failed' });
    expect(transition('sent', 'token_invalid')).toEqual({ ok: true, value: 'invalid_token' });
    expect(transition('failed', 'retry')).toEqual({ ok: true, value: 'queued' });
    const bad = transition('delivered', 'send_ok');
    expect(!bad.ok && bad.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(isDeliveryStatus('sent')).toBe(true);
    expect(isDeliveryStatus('lost')).toBe(false);
  });

  it('canTransition agrees with transition for every (state, event) pair', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...DELIVERY_STATUSES),
        fc.constantFrom(...EVENTS),
        (from, event) => {
          expect(canTransition(from, event)).toBe(transition(from, event).ok);
        },
      ),
    );
  });

  it('never leaves a terminal state', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<DeliveryStatus>('delivered', 'invalid_token'),
        fc.constantFrom(...EVENTS),
        (from, event) => {
          expect(canTransition(from, event)).toBe(false);
        },
      ),
    );
  });

  it('records a send', () => {
    const sent = recordSent(delivery(), 'ticket-1', now);
    expect(sent.ok && sent.value).toMatchObject({
      status: 'sent',
      providerMessageId: 'ticket-1',
      attempts: 1,
      sentAt: now,
    });
    expect(recordSent(delivery('sent'), 'x', now).ok).toBe(false);
  });

  it('keeps retrying transient failures until the attempt budget is spent', () => {
    let current = delivery();
    for (let i = 1; i < MAX_SEND_ATTEMPTS; i += 1) {
      const next = recordSendFailure(current, 'timeout');
      if (!next.ok) throw new Error('unexpected');
      expect(next.value.status).toBe('queued');
      expect(next.value.attempts).toBe(i);
      expect(next.value.error).toBe('timeout');
      current = next.value;
    }
    const last = recordSendFailure(current, 'timeout');
    expect(last.ok && last.value.status).toBe('failed');
    expect(last.ok && last.value.attempts).toBe(MAX_SEND_ATTEMPTS);
  });

  it('rejects permanently and retries explicitly', () => {
    const rejected = recordRejected(delivery(), 'MessageTooBig');
    expect(rejected.ok && rejected.value).toMatchObject({
      status: 'failed',
      error: 'MessageTooBig',
      attempts: 1,
    });
    if (!rejected.ok) return;
    const retried = retryDelivery(rejected.value);
    expect(retried.ok && retried.value).toMatchObject({
      status: 'queued',
      error: null,
      attempts: 0,
    });
    expect(retryDelivery(delivery()).ok).toBe(false);
  });

  it('marks invalid tokens from a ticket or a receipt', () => {
    const fromTicket = recordInvalidToken(delivery(), 'DeviceNotRegistered', now);
    expect(fromTicket.ok && fromTicket.value).toMatchObject({
      status: 'invalid_token',
      attempts: 1,
      receiptCheckedAt: null,
    });
    const fromReceipt = recordInvalidToken(delivery('sent', 1), 'DeviceNotRegistered', now);
    expect(fromReceipt.ok && fromReceipt.value).toMatchObject({
      status: 'invalid_token',
      attempts: 1,
      receiptCheckedAt: now,
    });
  });

  it('applies receipts', () => {
    const ok = recordReceipt(delivery('sent'), { kind: 'ok' }, now);
    expect(ok.ok && ok.value).toMatchObject({
      status: 'delivered',
      receiptCheckedAt: now,
      error: null,
    });
    const failed = recordReceipt(
      delivery('sent'),
      { kind: 'error', error: 'MessageRateExceeded' },
      now,
    );
    expect(failed.ok && failed.value).toMatchObject({
      status: 'failed',
      error: 'MessageRateExceeded',
    });
    const invalid = recordReceipt(delivery('sent'), { kind: 'invalid_token', error: 'gone' }, now);
    expect(invalid.ok && invalid.value.status).toBe('invalid_token');
    expect(recordReceipt(delivery('queued'), { kind: 'ok' }, now).ok).toBe(false);
    expect(recordReceiptUnavailable(delivery('sent'), now)).toMatchObject({
      status: 'sent',
      receiptCheckedAt: now,
    });
  });
});
