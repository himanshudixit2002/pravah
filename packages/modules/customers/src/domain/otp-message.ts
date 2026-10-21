import { maskContact } from './contact';
import { type OtpMessage } from './ports';

export interface RenderedOtpMessage {
  /** Email subject; SMS adapters ignore it. */
  readonly subject: string;
  /** Plain text for SMS and the email body. */
  readonly text: string;
}

/**
 * One wording for every channel, so the SMS and email adapters cannot drift. The message names the
 * action (linking a business's record) and never the business itself: nothing is revealed before the
 * code is confirmed.
 */
export function renderOtpMessage(message: OtpMessage): RenderedOtpMessage {
  const minutes = Math.max(1, Math.round((message.expiresAt.getTime() - Date.now()) / 60_000));
  const subject = `${message.otp} is your Pravah verification code`;
  const text =
    `Your Pravah verification code is ${message.otp}. Enter it to link purchases recorded against ` +
    `${maskContact(message.contact)} to your account. It expires in ${minutes} minutes. ` +
    'If you did not request this, ignore this message.';
  return { subject, text };
}
