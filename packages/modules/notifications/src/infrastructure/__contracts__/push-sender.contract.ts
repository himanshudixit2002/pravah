import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type PushSender } from '../../domain/ports';
import { type PushMessage } from '../../domain/push';

export const VALID_TOKENS = [
  'ExponentPushToken[contract-aaaaaaaaaaaaaaaaaaaaaa]',
  'ExponentPushToken[contract-bbbbbbbbbbbbbbbbbbbbbb]',
  'ExpoPushToken[contract-cccccccccccccccccccccccccc]',
] as const;

export function pushMessage(to: string, index = 0): PushMessage {
  return {
    to,
    title: `Title ${index}`,
    body: `Body ${index}`,
    data: { index },
    priority: 'default',
    channelId: 'default',
    ttlSeconds: 3600,
  };
}

/**
 * Every push adapter must honour: one ticket per message in order, malformed tokens rejected per
 * message (not as a transport failure), and receipts only for ids the provider knows.
 */
export const pushSenderContract: ContractSuite<PushSender> = (factory) => {
  it('returns one ticket per message, in order', async () => {
    const sender = await factory();
    const result = await sender.send(VALID_TOKENS.map((to, i) => pushMessage(to, i)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((t) => t.to)).toEqual([...VALID_TOKENS]);
    for (const ticket of result.value) {
      expect(ticket.status).toBe('ok');
      if (ticket.status === 'ok') expect(ticket.id.length).toBeGreaterThan(0);
    }
  });

  it('returns an empty ticket list for no messages', async () => {
    const sender = await factory();
    const result = await sender.send([]);
    expect(result).toEqual({ ok: true, value: [] });
  });

  it('rejects a malformed token with an error ticket, leaving the others untouched', async () => {
    const sender = await factory();
    const result = await sender.send([
      pushMessage(VALID_TOKENS[0], 0),
      pushMessage('not-a-token', 1),
      pushMessage(VALID_TOKENS[1], 2),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((t) => t.status)).toEqual(['ok', 'error', 'ok']);
    const bad = result.value[1];
    if (bad?.status === 'error') {
      expect(['InvalidToken', 'DeviceNotRegistered']).toContain(bad.error);
    }
  });

  it('answers receipts for known ticket ids and omits unknown ones', async () => {
    const sender = await factory();
    const sent = await sender.send([pushMessage(VALID_TOKENS[0], 0)]);
    if (!sent.ok) throw new Error('send failed');
    const ticket = sent.value[0];
    if (ticket?.status !== 'ok') throw new Error('expected an ok ticket');
    const receipts = await sender.getReceipts([ticket.id, 'unknown-ticket-id']);
    expect(receipts.ok).toBe(true);
    if (!receipts.ok) return;
    expect(receipts.value.map((r) => r.id)).toEqual([ticket.id]);
    expect(['ok', 'error']).toContain(receipts.value[0]?.status);
  });

  it('exposes a stable provider name', async () => {
    const sender = await factory();
    expect(sender.provider.length).toBeGreaterThan(0);
  });
};
