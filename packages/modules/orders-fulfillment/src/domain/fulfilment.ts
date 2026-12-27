import { err, ok, type DomainError, type Result, type UserId } from '@pravah/kernel';
import { OrderErrors } from './errors';
import { type FileId, type FulfilmentMethod, ORDER_LIMITS, type ProofType } from './types';

/** Proof that a delivery (or a counter pickup) happened: a photo or the customer's OTP. */
export interface ProofOfDelivery {
  readonly type: ProofType;
  /** The photo's file id (files module); `null` for OTP proof. */
  readonly fileId: FileId | null;
  readonly capturedAt: Date;
  readonly capturedBy: UserId | null;
}

/**
 * The non-secret state of a delivery OTP. The hash itself never leaves storage: the repository (or
 * `orders_capture_proof`) compares it, and no client can read the column.
 */
export interface DeliveryOtpState {
  readonly issuedAt: Date;
  readonly expiresAt: Date;
  readonly attempts: number;
  readonly maxAttempts: number;
}

/** How an order reaches the customer (`order_fulfilments`, one row per order). */
export interface Fulfilment {
  readonly method: FulfilmentMethod;
  readonly assigneeUserId: UserId | null;
  readonly courierName: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly dispatchedAt: Date | null;
  readonly proof: ProofOfDelivery | null;
  readonly otp: DeliveryOtpState | null;
}

export function newFulfilment(method: FulfilmentMethod): Fulfilment {
  return {
    method,
    assigneeUserId: null,
    courierName: null,
    trackingNumber: null,
    trackingUrl: null,
    dispatchedAt: null,
    proof: null,
    otp: null,
  };
}

/** A courier hand-over as the business records it (or `CourierPort` books it). */
export interface CourierDetails {
  readonly courierName: string;
  readonly trackingNumber: string;
  readonly trackingUrl: string | null;
}

export function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\/[^\s/$.?#][^\s]*$/i.test(value)) return false;
  return value.length <= ORDER_LIMITS.maxUrlLength;
}

/** Trimmed courier name and tracking number are required; the link, when given, is HTTPS. */
export function validateCourierDetails(input: {
  readonly courierName: string | null | undefined;
  readonly trackingNumber: string | null | undefined;
  readonly trackingUrl?: string | null | undefined;
}): Result<CourierDetails, DomainError> {
  const courierName = input.courierName?.trim() ?? '';
  const trackingNumber = input.trackingNumber?.trim() ?? '';
  if (courierName.length === 0 || trackingNumber.length === 0) {
    return err(OrderErrors.CourierDetailsRequired());
  }
  if (courierName.length > ORDER_LIMITS.maxCourierNameLength) {
    return err(OrderErrors.CourierDetailsRequired({ field: 'courierName', reason: 'too long' }));
  }
  if (
    trackingNumber.length > ORDER_LIMITS.maxTrackingNumberLength ||
    !/^[A-Za-z0-9-]+$/.test(trackingNumber)
  ) {
    return err(
      OrderErrors.CourierDetailsRequired({
        field: 'trackingNumber',
        reason: 'letters, digits and hyphens, at most 64',
      }),
    );
  }
  const url = input.trackingUrl?.trim() ?? '';
  if (url.length > 0 && !isHttpsUrl(url)) {
    return err(OrderErrors.CourierDetailsRequired({ field: 'trackingUrl', reason: 'https link' }));
  }
  return ok({ courierName, trackingNumber, trackingUrl: url.length > 0 ? url : null });
}
