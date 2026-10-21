import { err, type AsyncResult } from '@pravah/kernel';
import { NotificationErrors } from '../../domain/errors';
import {
  type EmailMessage,
  type EmailSender,
  type SendReceipt,
  type SmsSender,
  type TextMessage,
  type WhatsAppSender,
} from '../../domain/ports';

/**
 * Production stand-ins until a provider is chosen. Every send fails with `ProviderNotConfigured`, which
 * the dispatcher records as a rejected delivery instead of retrying forever. Templates that list these
 * channels still land in the inbox and on push.
 */

// TODO(later-email-provider): replace with the transactional email adapter (Resend/SES) selected in an ADR.
export class UnconfiguredEmailSender implements EmailSender {
  readonly provider = 'email-unconfigured';

  send(_message: EmailMessage): AsyncResult<SendReceipt> {
    return Promise.resolve(err(NotificationErrors.ProviderNotConfigured({ channel: 'email' })));
  }
}

// TODO(later-sms-provider): replace with the DLT-registered SMS adapter (MSG91/Kaleyra) selected in an ADR.
export class UnconfiguredSmsSender implements SmsSender {
  readonly provider = 'sms-unconfigured';

  send(_message: TextMessage): AsyncResult<SendReceipt> {
    return Promise.resolve(err(NotificationErrors.ProviderNotConfigured({ channel: 'sms' })));
  }
}

// TODO(later-whatsapp-business): replace with the WhatsApp Business Cloud API adapter (template messages, opt-in).
export class UnconfiguredWhatsAppSender implements WhatsAppSender {
  readonly provider = 'whatsapp-unconfigured';

  send(_message: TextMessage): AsyncResult<SendReceipt> {
    return Promise.resolve(err(NotificationErrors.ProviderNotConfigured({ channel: 'whatsapp' })));
  }
}
