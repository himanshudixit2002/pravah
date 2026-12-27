import { describe, expect, it } from 'vitest';
import { negotiateLocale, parseAcceptLanguage } from './negotiate';

describe('parseAcceptLanguage', () => {
  it('orders tags by quality and keeps header order for ties', () => {
    expect(parseAcceptLanguage('en;q=0.8, hi-IN, hi;q=0.9, fr;q=0.8')).toEqual([
      'hi-IN',
      'hi',
      'en',
      'fr',
    ]);
  });

  it('drops wildcards, zero weights and garbage', () => {
    expect(parseAcceptLanguage('*, en;q=0, ;q=1, hi;q=abc, ta')).toEqual(['ta']);
    expect(parseAcceptLanguage(null)).toEqual([]);
  });
});

describe('negotiateLocale', () => {
  it('prefers a supported cookie over the browser', () => {
    expect(negotiateLocale({ cookie: 'hi-IN', acceptLanguage: 'en-IN' })).toBe('hi-IN');
  });

  it('ignores an unsupported cookie and matches the language alone', () => {
    expect(negotiateLocale({ cookie: 'fr-FR', acceptLanguage: 'fr, hi;q=0.5' })).toBe('hi-IN');
    expect(negotiateLocale({ cookie: undefined, acceptLanguage: 'en-GB' })).toBe('en-IN');
  });

  it('falls back to the given default, then to en-IN', () => {
    expect(negotiateLocale({ cookie: null, acceptLanguage: 'ja', fallback: 'hi-IN' })).toBe(
      'hi-IN',
    );
    expect(negotiateLocale({ cookie: null, acceptLanguage: null })).toBe('en-IN');
  });
});
