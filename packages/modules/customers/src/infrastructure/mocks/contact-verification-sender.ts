import { err, ok, type AsyncResult, type DomainError } from '@pravah/kernel';
import { renderOtpMessage, type RenderedOtpMessage } from '../../domain/otp-message';
import { type ContactVerificationSender, type OtpMessage } from '../../domain/ports';

export interface SentOtp {
  readonly message: OtpMessage;
  readonly rendered: RenderedOtpMessage;
}

/**
 * Records every code it was asked to deliver. Tests read the code back from `sent`; demos print it.
 * `failWith` makes the next send fail, so use cases prove they surface delivery errors.
 */
export class MockContactVerificationSender implements ContactVerificationSender {
  readonly sent: SentOtp[] = [];
  failWith: DomainError | null = null;

  sendOtp(message: OtpMessage): AsyncResult<void> {
    if (this.failWith !== null) {
      const failure = this.failWith;
      this.failWith = null;
      return Promise.resolve(err(failure));
    }
    this.sent.push({ message, rendered: renderOtpMessage(message) });
    return Promise.resolve(ok());
  }

  /** The most recent code sent to a contact value (or to anyone when omitted). */
  lastOtp(contactValue?: string): string | null {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) {
      const entry = this.sent[i];
      if (entry === undefined) continue;
      if (contactValue === undefined || entry.message.contact.value === contactValue) {
        return entry.message.otp;
      }
    }
    return null;
  }

  clear(): void {
    this.sent.length = 0;
  }
}
