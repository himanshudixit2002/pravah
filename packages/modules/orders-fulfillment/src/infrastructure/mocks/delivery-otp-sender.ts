import { err, ok, type AsyncResult, type DomainError } from '@pravah/kernel';
import { type DeliveryOtpMessage, type DeliveryOtpSender } from '../../domain/ports';

/**
 * Records delivery OTPs instead of sending them (local development and tests). The production
 * sender hands the code to the notifications module's push/SMS channels.
 */
export class MockDeliveryOtpSender implements DeliveryOtpSender {
  readonly sent: DeliveryOtpMessage[] = [];
  private failure: DomainError | null = null;

  /** The next send fails with `error` (tests of the resend path). */
  failNext(error: DomainError): void {
    this.failure = error;
  }

  lastCodeFor(orderId: string): string | null {
    return [...this.sent].reverse().find((m) => m.orderId === orderId)?.code ?? null;
  }

  send(message: DeliveryOtpMessage): AsyncResult<void> {
    if (this.failure !== null) {
      const failure = this.failure;
      this.failure = null;
      return Promise.resolve(err(failure));
    }
    this.sent.push(message);
    return Promise.resolve(ok());
  }
}
