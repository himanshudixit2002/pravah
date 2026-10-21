import { err, ok, type AsyncResult, type DomainError } from '@pravah/kernel';
import {
  type EmailMessage,
  type EmailSender,
  type PushSender,
  type SendReceipt,
  type SmsSender,
  type TextMessage,
  type WhatsAppSender,
} from '../../domain/ports';
import {
  type PushErrorCode,
  type PushMessage,
  type PushReceipt,
  type PushTicket,
} from '../../domain/push';
import { EXPO_PUSH_TOKEN_PATTERN } from '../../domain/push-token';

/**
 * Records every push and behaves like Expo: one ticket per message, malformed tokens are rejected,
 * and tests can script per-token errors and per-ticket receipts.
 */
export class MockPushSender implements PushSender {
  readonly provider = 'mock-push';
  readonly sent: PushMessage[] = [];
  readonly receiptRequests: string[][] = [];
  private readonly ticketErrors = new Map<string, { error: PushErrorCode; message: string }>();
  private readonly receipts = new Map<string, PushReceipt>();
  private transportError: DomainError | null = null;
  private counter = 0;

  /** Every message to this token gets an error ticket. */
  failToken(token: string, error: PushErrorCode, message: string = error): void {
    this.ticketErrors.set(token, { error, message });
  }

  /** The next receipt lookup for this ticket id answers with this. */
  setReceipt(id: string, receipt: PushReceipt): void {
    this.receipts.set(id, receipt);
  }

  /** The next `send` fails as a whole (network down). */
  failTransportOnce(error: DomainError): void {
    this.transportError = error;
  }

  send(messages: readonly PushMessage[]): AsyncResult<readonly PushTicket[]> {
    if (this.transportError) {
      const error = this.transportError;
      this.transportError = null;
      return Promise.resolve(err(error));
    }
    const tickets = messages.map((message): PushTicket => {
      this.sent.push(message);
      const scripted = this.ticketErrors.get(message.to);
      if (scripted) return { to: message.to, status: 'error', ...scripted };
      if (!EXPO_PUSH_TOKEN_PATTERN.test(message.to)) {
        return {
          to: message.to,
          status: 'error',
          error: 'InvalidToken',
          message: `${message.to} is not a valid Expo push token`,
        };
      }
      this.counter += 1;
      const id = `mock-ticket-${this.counter}`;
      // Receipts default to ok so the happy path needs no scripting.
      if (!this.receipts.has(id)) this.receipts.set(id, { id, status: 'ok' });
      return { to: message.to, status: 'ok', id };
    });
    return Promise.resolve(ok(tickets));
  }

  getReceipts(ids: readonly string[]): AsyncResult<readonly PushReceipt[]> {
    this.receiptRequests.push([...ids]);
    return Promise.resolve(ok(ids.map((id) => this.receipts.get(id)).filter(isDefined)));
  }
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

class RecordingSender<M> {
  readonly sent: M[] = [];
  private counter = 0;
  private nextError: DomainError | null = null;

  constructor(private readonly prefix: string) {}

  failNext(error: DomainError): void {
    this.nextError = error;
  }

  protected record(message: M): AsyncResult<SendReceipt> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      return Promise.resolve(err(error));
    }
    this.sent.push(message);
    this.counter += 1;
    return Promise.resolve(ok({ providerMessageId: `${this.prefix}-${this.counter}` }));
  }
}

export class MockEmailSender extends RecordingSender<EmailMessage> implements EmailSender {
  readonly provider = 'mock-email';

  constructor() {
    super('mock-email');
  }

  send(message: EmailMessage): AsyncResult<SendReceipt> {
    return this.record(message);
  }
}

export class MockSmsSender extends RecordingSender<TextMessage> implements SmsSender {
  readonly provider = 'mock-sms';

  constructor() {
    super('mock-sms');
  }

  send(message: TextMessage): AsyncResult<SendReceipt> {
    return this.record(message);
  }
}

export class MockWhatsAppSender extends RecordingSender<TextMessage> implements WhatsAppSender {
  readonly provider = 'mock-whatsapp';

  constructor() {
    super('mock-whatsapp');
  }

  send(message: TextMessage): AsyncResult<SendReceipt> {
    return this.record(message);
  }
}
