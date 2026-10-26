import { maskPhone } from '@pravah/ui-native';

/** "ravi.kumar@gmail.com" -> "ra•••@gmail.com": enough to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return '•••';
  const local = email.slice(0, at);
  const visible = local.slice(0, Math.min(2, local.length - 1));
  return `${visible}•••${email.slice(at)}`;
}

/** The sign-in destination or account contact as shown on screen (phone first, as in India). */
export function maskContact(contact: {
  readonly phone: string | null;
  readonly email: string | null;
}): string {
  if (contact.phone) return maskPhone(contact.phone);
  if (contact.email) return maskEmail(contact.email);
  return '';
}
