import { err, ok, type AsyncResult, type DomainError, type IdGenerator } from '@pravah/kernel';
import { type PaymentRefunds, type RefundRequest } from '../../domain/ports';
import { type RefundId } from '../../domain/types';

/**
 * Payments stand-in: refunds are accepted and remembered per idempotency key. The real adapter
 * calls the payments module's `RefundPayment` with server-side credentials; the gateway's webhook
 * then publishes `PaymentRefunded`, which the orders handler records.
 */
export class MockPaymentRefunds implements PaymentRefunds {
  readonly requests: RefundRequest[] = [];
  private readonly byKey = new Map<string, RefundId>();
  private failure: DomainError | null = null;

  constructor(private readonly ids: IdGenerator) {}

  failNext(error: DomainError): void {
    this.failure = error;
  }

  refund(request: RefundRequest): AsyncResult<{ readonly refundId: RefundId }> {
    if (this.failure !== null) {
      const failure = this.failure;
      this.failure = null;
      return Promise.resolve(err(failure));
    }
    const known = this.byKey.get(request.idempotencyKey);
    if (known !== undefined) return Promise.resolve(ok({ refundId: known }));
    const refundId = this.ids.next<'RefundId'>();
    this.byKey.set(request.idempotencyKey, refundId);
    this.requests.push(request);
    return Promise.resolve(ok({ refundId }));
  }
}
