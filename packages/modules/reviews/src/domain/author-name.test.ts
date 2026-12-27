import { describe, expect, it } from 'vitest';
import { maskAuthorName } from './author-name';

/**
 * Parity cases: `supabase/tests/reviews.sql` asserts `app.reviews_mask_name` returns the same for
 * each input, so the anonymous SQL read path and the in-memory adapters mask identically.
 */
const MASK_CASES: readonly (readonly [string | null, string | null])[] = [
  ['Priya Mehta', 'Priya M.'],
  ['Priya', 'Priya'],
  ['priya mehta', 'Priya M.'],
  ['Priya Ravi Sharma', 'Priya S.'],
  ['  Priya   Mehta  ', 'Priya M.'],
  ['Ravi\tKumar', 'Ravi K.'],
  ['प्रिया मेहता', 'प्रिया म.'],
  ['Élodie dubois', 'Élodie D.'],
  ['élodie émile', 'élodie é.'],
  ['', null],
  ['   ', null],
  [null, null],
];

describe('maskAuthorName', () => {
  it.each(MASK_CASES)('masks %j as %j', (input, expected) => {
    expect(maskAuthorName(input)).toBe(expected);
  });

  it('treats undefined as unknown', () => {
    expect(maskAuthorName(undefined)).toBeNull();
  });

  it('never reveals more than the first name and one initial', () => {
    const masked = maskAuthorName('Anjali Kapoor Deshmukh') ?? '';
    expect(masked).toBe('Anjali D.');
    expect(masked).not.toContain('Kapoor');
    expect(masked).not.toContain('Deshmukh');
  });
});
