import { describe, expect, it } from 'vitest';
import { MASKED_NAME_FALLBACK, maskName } from './name-masker';

describe('maskName', () => {
  it.each([
    ['Rahul Sharma', 'Rahul S.'],
    ['  rahul   kumar sharma ', 'Rahul S.'],
    ['Priya', 'Priya'],
    ['priya m', 'Priya M.'],
    ['राहुल शर्मा', 'राहुल श.'],
    ["D'Souza Anil", "D'Souza A."],
    ['Dr. Meera Iyer', 'Dr. I.'],
  ])('masks %j as %j', (input, expected) => {
    expect(maskName(input)).toBe(expected);
  });

  it('never shows phone numbers or emails saved as names', () => {
    expect(maskName('98765 43210')).toBe(MASKED_NAME_FALLBACK);
    expect(maskName('rahul@example.com')).toBe(MASKED_NAME_FALLBACK);
    expect(maskName('Rahul 9876543210')).toBe('Rahul');
    expect(maskName('')).toBe(MASKED_NAME_FALLBACK);
    expect(maskName('   ', 'Winner')).toBe('Winner');
  });
});
