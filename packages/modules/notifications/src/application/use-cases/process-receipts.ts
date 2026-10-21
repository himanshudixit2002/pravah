import { ok, type ActorContext, type AsyncResult, type Logger } from '@pravah/kernel';
import {
  recordReceipt,
  recordReceiptUnavailable,
  type Delivery,
  type ReceiptOutcome,
} from '../../domain/delivery';
import { type DeliveryLog, type PushSender, type PushTokenRepository } from '../../domain/ports';
import { PUSH_RECEIPT_DELAY_MS, isInvalidTokenError, type PushReceipt } from '../../domain/push';
import { requireDispatchAccess } from '../access';
import { DEFAULT_JOB_LIMIT, type JobInput } from './send-pending';

export interface ProcessReceiptsDeps {
  readonly push: PushSender;
  readonly deliveries: DeliveryLog;
  readonly pushTokens: PushTokenRepository;
  readonly logger: Logger;
}

export interface ReceiptsReport {
  readonly checked: number;
  readonly delivered: number;
  readonly failed: number;
  readonly invalidTokens: number;
  readonly pending: number;
}

/** Receipts older than this without an answer are given up on (Expo keeps them for about a day). */
export const RECEIPT_GIVE_UP_MS = 24 * 60 * 60 * 1000;

/**
 * Job: asks the push provider what happened to tickets sent at least 15 minutes ago, settles the
 * delivery rows and drops tokens the provider says are gone.
 */
export class ProcessReceiptsUseCase {
  constructor(private readonly deps: ProcessReceiptsDeps) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<ReceiptsReport> {
    const access = requireDispatchAccess(ctx);
    if (!access.ok) return access;
    const now = ctx.clock.now();
    const awaiting = await this.deps.deliveries.findAwaitingReceipts(
      this.deps.push.provider,
      new Date(now.getTime() - PUSH_RECEIPT_DELAY_MS),
      input.limit ?? DEFAULT_JOB_LIMIT,
    );
    if (!awaiting.ok) return awaiting;
    if (awaiting.value.length === 0) {
      return ok({ checked: 0, delivered: 0, failed: 0, invalidTokens: 0, pending: 0 });
    }

    const ids = [...new Set(awaiting.value.map((d) => d.providerMessageId).filter(isString))];
    const receipts = await this.deps.push.getReceipts(ids);
    if (!receipts.ok) return receipts;
    const byId = new Map(receipts.value.map((r) => [r.id, r]));

    const updated: Delivery[] = [];
    const invalidTokens = new Set<string>();
    let delivered = 0;
    let failed = 0;
    let pending = 0;
    for (const delivery of awaiting.value) {
      const receipt = delivery.providerMessageId ? byId.get(delivery.providerMessageId) : undefined;
      if (!receipt) {
        const sentAt = delivery.sentAt?.getTime() ?? now.getTime();
        if (now.getTime() - sentAt >= RECEIPT_GIVE_UP_MS) {
          updated.push(recordReceiptUnavailable(delivery, now));
        } else {
          pending += 1;
        }
        continue;
      }
      const outcome = toOutcome(receipt);
      const next = recordReceipt(delivery, outcome, now);
      if (!next.ok) {
        this.deps.logger.warn('receipt ignored', {
          deliveryId: delivery.id,
          code: next.error.code,
        });
        continue;
      }
      updated.push(next.value);
      if (outcome.kind === 'ok') delivered += 1;
      else if (outcome.kind === 'invalid_token') {
        if (delivery.recipient) invalidTokens.add(delivery.recipient);
      } else failed += 1;
    }

    const saved = await this.deps.deliveries.saveAll(updated);
    if (!saved.ok) return saved;
    if (invalidTokens.size > 0) {
      const dropped = await this.deps.pushTokens.invalidate([...invalidTokens], now);
      if (!dropped.ok) return dropped;
    }
    return ok({
      checked: awaiting.value.length,
      delivered,
      failed,
      invalidTokens: invalidTokens.size,
      pending,
    });
  }
}

function toOutcome(receipt: PushReceipt): ReceiptOutcome {
  if (receipt.status === 'ok') return { kind: 'ok' };
  const error = `${receipt.error}: ${receipt.message}`;
  return isInvalidTokenError(receipt.error)
    ? { kind: 'invalid_token', error }
    : { kind: 'error', error };
}

function isString(value: string | null): value is string {
  return value !== null;
}
