/** What the ticker shows when a name has nothing safe to show. */
export const MASKED_NAME_FALLBACK = 'Customer';

/** Tokens that look like contact details never reach a public page. */
const CONTACT_LIKE = /[0-9@]/;

function capitalize(word: string): string {
  const [first = '', ...rest] = Array.from(word);
  return first.toLocaleUpperCase('en-IN') + rest.join('');
}

/**
 * Public winner names (SPEC: "Rahul S."): the first name, then the first letter of the last name.
 * Tokens with digits or `@` are dropped, because businesses sometimes save a phone number or email
 * as the display name; nothing left means `fallback`. Works for any script ("राहुल शर्मा" → "राहुल श.").
 */
export function maskName(fullName: string, fallback = MASKED_NAME_FALLBACK): string {
  const tokens = fullName
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}.'-]+$/gu, ''))
    .filter((token) => token.length > 0 && !CONTACT_LIKE.test(token));
  const [first, ...others] = tokens;
  if (first === undefined) return fallback;
  const last = others.at(-1);
  if (last === undefined) return capitalize(first);
  const initial = Array.from(last)[0] ?? '';
  return `${capitalize(first)} ${initial.toLocaleUpperCase('en-IN')}.`;
}
