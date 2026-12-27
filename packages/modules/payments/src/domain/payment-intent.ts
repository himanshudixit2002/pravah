import {
  CommonErrors,
  err,
  isUuid,
  ok,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import {
  IDEMPOTENCY_KEY_PATTERN,
  MAX_CALLER_NOTES,
  MAX_DESCRIPTION_LENGTH,
  MAX_NOTE_LENGTH,
  NOTE_KEY_PATTERN,
  REFERENCES_BY_FLOW,
  type PaymentFlow,
  type PaymentReferenceType,
} from './constants';
import { PaymentErrors } from './errors';
import { RESERVED_NOTE_PREFIX, type GatewayNotes } from './notes';

/**
 * What someone wants paid: the flow, the document it settles, the amount and the client's
 * idempotency key. Built server-side only, after the amount was read from the owning module.
 */
export interface PaymentIntent {
  readonly organizationId: OrganizationId;
  readonly flow: PaymentFlow;
  readonly referenceType: PaymentReferenceType;
  readonly referenceId: string;
  readonly amount: Money;
  readonly customerId: CustomerId | null;
  readonly description: string | null;
  readonly metadata: GatewayNotes;
  readonly idempotencyKey: string;
}

export type PaymentIntentInput = PaymentIntent;

function invalid(field: string, reason: string): DomainError {
  return CommonErrors.ValidationFailed({ field, reason });
}

export function validateIdempotencyKey(key: string): Result<string, DomainError> {
  return IDEMPOTENCY_KEY_PATTERN.test(key)
    ? ok(key)
    : err(invalid('idempotencyKey', '8-128 letters, digits, dots, dashes, colons or underscores'));
}

export function validateMetadata(metadata: GatewayNotes): Result<GatewayNotes, DomainError> {
  const entries = Object.entries(metadata);
  if (entries.length > MAX_CALLER_NOTES) {
    return err(invalid('metadata', `at most ${MAX_CALLER_NOTES} keys`));
  }
  for (const [key, value] of entries) {
    if (!NOTE_KEY_PATTERN.test(key) || key.startsWith(RESERVED_NOTE_PREFIX)) {
      return err(invalid(`metadata.${key}`, 'keys are snake_case and may not start with pravah_'));
    }
    if (value.length > MAX_NOTE_LENGTH) {
      return err(invalid(`metadata.${key}`, `at most ${MAX_NOTE_LENGTH} characters`));
    }
  }
  return ok(metadata);
}

export function validatePositiveAmount(amount: Money): Result<Money, DomainError> {
  return amount.isPositive()
    ? ok(amount)
    : err(PaymentErrors.InvalidAmount({ amount: amount.toJSON() }));
}

/** Checks every invariant of an intent; the result is safe to send to a gateway. */
export function createPaymentIntent(input: PaymentIntentInput): Result<PaymentIntent, DomainError> {
  if (!REFERENCES_BY_FLOW[input.flow].includes(input.referenceType)) {
    return err(
      PaymentErrors.ReferenceUnsupported({ flow: input.flow, referenceType: input.referenceType }),
    );
  }
  if (!isUuid(input.referenceId)) return err(invalid('referenceId', 'must be a UUID'));
  const amount = validatePositiveAmount(input.amount);
  if (!amount.ok) return amount;
  const key = validateIdempotencyKey(input.idempotencyKey);
  if (!key.ok) return key;
  const metadata = validateMetadata(input.metadata);
  if (!metadata.ok) return metadata;
  const description = input.description?.trim() ?? '';
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return err(invalid('description', `at most ${MAX_DESCRIPTION_LENGTH} characters`));
  }
  return ok({ ...input, description: description === '' ? null : description });
}

/** Two requests with one idempotency key must ask for the same thing. */
export function sameIntent(
  existing: Pick<PaymentIntent, 'flow' | 'referenceType' | 'referenceId' | 'amount'>,
  requested: Pick<PaymentIntent, 'flow' | 'referenceType' | 'referenceId' | 'amount'>,
): boolean {
  return (
    existing.flow === requested.flow &&
    existing.referenceType === requested.referenceType &&
    existing.referenceId === requested.referenceId &&
    existing.amount.equals(requested.amount)
  );
}
