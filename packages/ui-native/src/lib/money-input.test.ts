import { describe, expect, it } from 'vitest';
import { Money } from '@pravah/kernel';
import { moneyToText, parseMoneyText, sanitizeMoneyText } from './money-input';

describe('money input parsing', () => {
  it('sanitizes typed text', () => {
    expect(sanitizeMoneyText('1,234.567', 2)).toBe('1234.56');
    expect(sanitizeMoneyText('1,00,000', 2)).toBe('100000');
    expect(sanitizeMoneyText('007', 2)).toBe('7');
    expect(sanitizeMoneyText('0', 2)).toBe('0');
    expect(sanitizeMoneyText('.5', 2)).toBe('0.5');
    expect(sanitizeMoneyText('12.', 2)).toBe('12.');
    expect(sanitizeMoneyText('1.2.3', 2)).toBe('1.23');
    expect(sanitizeMoneyText('abc', 2)).toBe('');
    expect(sanitizeMoneyText('12.5', 0)).toBe('125');
  });

  it('parses to exact minor units', () => {
    expect(parseMoneyText('123.45')?.amount).toBe(12345n);
    expect(parseMoneyText('12.')?.amount).toBe(1200n);
    expect(parseMoneyText('0.5')?.amount).toBe(50n);
    expect(parseMoneyText('')).toBeNull();
    expect(parseMoneyText('.')).toBeNull();
    expect(parseMoneyText('1,00,000')?.amount).toBe(10000000n);
  });

  it('renders values back as light text', () => {
    expect(moneyToText(Money.of(12300, 'INR'))).toBe('123');
    expect(moneyToText(Money.of(12345, 'INR'))).toBe('123.45');
    expect(moneyToText(Money.of(12300, 'INR'), false)).toBe('123.00');
    expect(moneyToText(null)).toBe('');
  });
});
