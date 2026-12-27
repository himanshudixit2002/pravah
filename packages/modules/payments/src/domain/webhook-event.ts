import { type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider, type WebhookEventStatus } from './constants';
import { type GatewayEvent } from './gateway-event';
import { type PaymentId, type WebhookEventId } from './ids';

/**
 * A stored webhook (`payment_events`). Every body is stored before it is processed (ADR-0009),
 * including bodies whose signature failed, so platform admins can see probes. Only events with a
 * valid signature claim their provider event id: a forged body can never shadow a real one.
 */
export interface WebhookEventRecord {
  readonly id: WebhookEventId;
  readonly provider: GatewayProvider;
  readonly providerEventId: string;
  readonly eventType: string;
  readonly payload: unknown;
  readonly signatureValid: boolean;
  readonly status: WebhookEventStatus;
  readonly attempts: number;
  readonly organizationId: OrganizationId | null;
  readonly paymentId: PaymentId | null;
  readonly receivedAt: Date;
  readonly processedAt: Date | null;
  readonly processingError: string | null;
}

/** What `PaymentEventStore.apply` stores and processes in one transaction. */
export interface WebhookEnvelope {
  readonly provider: GatewayProvider;
  readonly providerEventId: string;
  readonly eventType: string;
  readonly payload: unknown;
  /** Null when the signature was invalid: the body is stored, never interpreted. */
  readonly event: GatewayEvent | null;
  readonly signatureValid: boolean;
  readonly receivedAt: Date;
  readonly correlationId: string;
}

export const WEBHOOK_OUTCOMES = [
  'processed',
  'duplicate',
  'parked',
  'ignored',
  'rejected',
] as const;
export type WebhookOutcomeStatus = (typeof WEBHOOK_OUTCOMES)[number];

export interface WebhookOutcome {
  readonly status: WebhookOutcomeStatus;
  readonly eventId: WebhookEventId;
  readonly paymentId: PaymentId | null;
  /** For `parked`: the error that stopped processing (the retry job tries again later). */
  readonly errorCode: string | null;
}

/** The HTTP status a webhook endpoint answers with: providers retry anything but 2xx. */
export function httpStatusFor(outcome: WebhookOutcomeStatus): number {
  return outcome === 'rejected' ? 401 : 200;
}
