import { type OrganizationId } from '@pravah/kernel';

/**
 * A payment provider webhook as the payments module stored it (`payment_events`). Read only, and
 * only when that table exists: payments migrates after this module.
 */
export interface WebhookLog {
  readonly id: string;
  readonly provider: string;
  readonly providerEventId: string | null;
  readonly eventType: string;
  readonly signatureValid: boolean | null;
  readonly receivedAt: Date;
  readonly processedAt: Date | null;
  readonly processingError: string | null;
  readonly payload: unknown;
}

export const WEBHOOK_STATES = ['processed', 'failed', 'pending'] as const;
export type WebhookState = (typeof WEBHOOK_STATES)[number];

export interface WebhookLogFilter {
  readonly provider?: string | undefined;
  readonly eventType?: string | undefined;
  readonly state?: WebhookState | undefined;
}

/** An outbox event that is not delivered yet and whose last attempt failed. */
export interface FailedOutboxEvent {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly organizationId: OrganizationId | null;
  readonly occurredAt: Date;
  readonly attempts: number;
  readonly lastError: string;
  readonly createdAt: Date;
}

export function webhookState(
  log: Pick<WebhookLog, 'processedAt' | 'processingError'>,
): WebhookState {
  if (log.processingError !== null) return 'failed';
  return log.processedAt === null ? 'pending' : 'processed';
}
