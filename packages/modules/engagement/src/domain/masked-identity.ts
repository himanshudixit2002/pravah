import { Phone } from '@pravah/kernel';

/**
 * How a winner appears in public: "Rahul S." and "+91 98XXX XX210". The SQL functions
 * `app.engagement_mask_name` and `app.engagement_mask_phone` implement the same rules for the
 * `public_winners` view; pgTAP checks both against the same examples.
 */
export interface MaskedIdentity {
  readonly name: string;
  readonly phone: string | null;
}

export const ANONYMOUS_NAME = 'Customer';

function initial(word: string): string {
  const first = Array.from(word)[0] ?? '';
  return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
}

/** First word kept, last word reduced to its initial: "Rahul Kumar Sharma" → "Rahul S.". */
export function maskName(displayName: string): string {
  const words = displayName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const first = words[0];
  if (first === undefined) return ANONYMOUS_NAME;
  const last = words[words.length - 1];
  return words.length === 1 || last === undefined ? first : `${first} ${initial(last)}.`;
}

/** The kernel's `Phone.masked()` for valid numbers; a generic mask for anything else stored. */
export function maskPhone(phone: string | null): string | null {
  if (phone === null || phone.trim().length === 0) return null;
  const parsed = Phone.create(phone);
  if (parsed.ok) return parsed.value.masked();
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return 'XXXX';
  return `+${digits.slice(0, 2)}${'X'.repeat(digits.length - 5)}${digits.slice(-3)}`;
}

export function maskIdentity(displayName: string, phone: string | null): MaskedIdentity {
  return { name: maskName(displayName), phone: maskPhone(phone) };
}
