import { CommonErrors, Email, Phone, err, ok, type Result } from '@pravah/kernel';
import { type ContactType } from './types';

/** A normalised contact: E.164 phone or lower-cased email. The value is what the database stores. */
export interface Contact {
  readonly type: ContactType;
  readonly value: string;
}

export function normalizePhone(raw: string): Result<string> {
  const phone = Phone.create(raw);
  return phone.ok ? ok(phone.value.e164) : phone;
}

export function normalizeEmail(raw: string): Result<string> {
  const email = Email.create(raw);
  return email.ok ? ok(email.value.value) : email;
}

export function phoneContact(raw: string): Result<Contact> {
  const value = normalizePhone(raw);
  return value.ok ? ok({ type: 'phone', value: value.value }) : value;
}

export function emailContact(raw: string): Result<Contact> {
  const value = normalizeEmail(raw);
  return value.ok ? ok({ type: 'email', value: value.value }) : value;
}

/** Detects the contact type from the raw input: anything with an `@` is an email, the rest a phone. */
export function parseContact(raw: string, type?: ContactType): Result<Contact> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return err(CommonErrors.ValidationFailed({ field: 'contact', reason: 'contact is required' }));
  }
  const resolved = type ?? (trimmed.includes('@') ? 'email' : 'phone');
  return resolved === 'email' ? emailContact(trimmed) : phoneContact(trimmed);
}

/** "+91 98XXX XX210" or "ra•••@gmail.com": enough to recognise, not enough to contact. */
export function maskContact(contact: Contact): string {
  if (contact.type === 'phone') {
    const phone = Phone.create(contact.value);
    return phone.ok ? phone.value.masked() : `${contact.value.slice(0, 3)}XXXX`;
  }
  const email = Email.create(contact.value);
  return email.ok ? email.value.masked() : '•••';
}

export function sameContact(a: Contact, b: Contact): boolean {
  return a.type === b.type && a.value === b.value;
}
