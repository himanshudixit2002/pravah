import { err, ok, type AsyncResult, type Logger, noopLogger } from '@pravah/kernel';
import { z } from 'zod';
import { NotificationErrors } from '../../domain/errors';
import { type PushSender } from '../../domain/ports';
import {
  PUSH_RECEIPT_BATCH_SIZE,
  PUSH_SEND_BATCH_SIZE,
  isPushErrorCode,
  type PushErrorCode,
  type PushMessage,
  type PushReceipt,
  type PushTicket,
} from '../../domain/push';

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';

/** The subset of `fetch` the sender uses; injected so tests and Deno/Node share one adapter. */
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface ExpoPushSenderOptions {
  readonly fetch: FetchLike;
  /** Expo access token (enhanced security); optional for the default project setup. */
  readonly accessToken?: string;
  readonly logger?: Logger;
  readonly sendUrl?: string;
  readonly receiptsUrl?: string;
}

const ErrorDetails = z.object({ error: z.string().optional() }).passthrough();

const TicketSchema = z.union([
  z.object({ status: z.literal('ok'), id: z.string() }),
  z.object({
    status: z.literal('error'),
    message: z.string().optional(),
    details: ErrorDetails.optional(),
  }),
]);

const SendResponseSchema = z.object({
  data: z.array(TicketSchema).optional(),
  errors: z
    .array(z.object({ code: z.string().optional(), message: z.string().optional() }))
    .optional(),
});

const ReceiptSchema = z.union([
  z.object({ status: z.literal('ok') }),
  z.object({
    status: z.literal('error'),
    message: z.string().optional(),
    details: ErrorDetails.optional(),
  }),
]);

const ReceiptsResponseSchema = z.object({
  data: z.record(z.string(), ReceiptSchema).optional(),
  errors: z
    .array(z.object({ code: z.string().optional(), message: z.string().optional() }))
    .optional(),
});

function toErrorCode(details: { error?: string | undefined } | undefined): PushErrorCode {
  return details?.error && isPushErrorCode(details.error) ? details.error : 'Unknown';
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Expo Push API client. Sends in chunks of 100, maps Expo's error names onto the domain codes and
 * fetches receipts in chunks of 300. Transport failures are returned as errors so the dispatcher can
 * leave deliveries queued; the caller never sees an exception.
 */
export class ExpoPushSender implements PushSender {
  readonly provider = 'expo';
  private readonly logger: Logger;

  constructor(private readonly options: ExpoPushSenderOptions) {
    this.logger = options.logger ?? noopLogger;
  }

  async send(messages: readonly PushMessage[]): AsyncResult<readonly PushTicket[]> {
    const tickets: PushTicket[] = [];
    for (const batch of chunk(messages, PUSH_SEND_BATCH_SIZE)) {
      const response = await this.post(
        this.options.sendUrl ?? EXPO_PUSH_SEND_URL,
        batch.map((m) => ({
          to: m.to,
          title: m.title,
          body: m.body,
          data: m.data,
          sound: 'default',
          priority: m.priority,
          channelId: m.channelId,
          ttl: m.ttlSeconds,
        })),
      );
      if (!response.ok) return err(NotificationErrors.PushSendFailed(response.error));
      const parsed = SendResponseSchema.safeParse(response.value);
      if (!parsed.success || !parsed.data.data) {
        return err(
          NotificationErrors.PushSendFailed({
            reason: 'unexpected response',
            errors: parsed.success ? parsed.data.errors : parsed.error.issues.map((i) => i.message),
          }),
        );
      }
      if (parsed.data.data.length !== batch.length) {
        return err(
          NotificationErrors.PushSendFailed({
            reason: 'ticket count mismatch',
            expected: batch.length,
            received: parsed.data.data.length,
          }),
        );
      }
      parsed.data.data.forEach((ticket, index) => {
        const to = batch[index]?.to ?? '';
        tickets.push(
          ticket.status === 'ok'
            ? { to, status: 'ok', id: ticket.id }
            : {
                to,
                status: 'error',
                error: toErrorCode(ticket.details),
                message: ticket.message ?? 'Expo rejected the message',
              },
        );
      });
    }
    return ok(tickets);
  }

  async getReceipts(ids: readonly string[]): AsyncResult<readonly PushReceipt[]> {
    const receipts: PushReceipt[] = [];
    for (const batch of chunk(ids, PUSH_RECEIPT_BATCH_SIZE)) {
      const response = await this.post(this.options.receiptsUrl ?? EXPO_PUSH_RECEIPTS_URL, {
        ids: batch,
      });
      if (!response.ok) return err(NotificationErrors.ReceiptFetchFailed(response.error));
      const parsed = ReceiptsResponseSchema.safeParse(response.value);
      if (!parsed.success) {
        return err(NotificationErrors.ReceiptFetchFailed({ reason: 'unexpected response' }));
      }
      for (const [id, receipt] of Object.entries(parsed.data.data ?? {})) {
        receipts.push(
          receipt.status === 'ok'
            ? { id, status: 'ok' }
            : {
                id,
                status: 'error',
                error: toErrorCode(receipt.details),
                message: receipt.message ?? 'Expo could not deliver the message',
              },
        );
      }
    }
    return ok(receipts);
  }

  private async post(
    url: string,
    body: unknown,
  ): Promise<{ ok: true; value: unknown } | { ok: false; error: Record<string, unknown> }> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      'content-type': 'application/json',
      'accept-encoding': 'gzip, deflate',
    };
    if (this.options.accessToken) headers.authorization = `Bearer ${this.options.accessToken}`;
    try {
      const response = await this.options.fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        this.logger.warn('expo push request failed', { url, status: response.status });
        return { ok: false, error: { status: response.status } };
      }
      return { ok: true, value: await response.json() };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      this.logger.warn('expo push request threw', { url, message });
      return { ok: false, error: { cause: message } };
    }
  }
}
