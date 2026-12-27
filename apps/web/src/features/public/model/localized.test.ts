import { describe, expect, it } from 'vitest';
import { distanceParts, localized } from './localized';

describe('localized data', () => {
  const cafe = { en: 'Café', hi: 'कैफ़े' };

  it('picks Hindi for Hindi locales and English otherwise', () => {
    expect(localized(cafe, 'hi-IN')).toBe('कैफ़े');
    expect(localized(cafe, 'en-IN')).toBe('Café');
    expect(localized(cafe, 'ta-IN')).toBe('Café');
  });

  it('falls back to the other language when one is blank', () => {
    expect(localized({ en: 'Café', hi: '' }, 'hi-IN')).toBe('Café');
    expect(localized({ en: '', hi: 'कैफ़े' }, 'en-IN')).toBe('कैफ़े');
  });
});

describe('distance on business cards', () => {
  it('uses metres under a kilometre, rounded to 50 m and never below 50 m', () => {
    expect(distanceParts(0.234)).toEqual({ unit: 'm', value: 250 });
    expect(distanceParts(0.01)).toEqual({ unit: 'm', value: 50 });
  });

  it('uses one decimal under ten kilometres and whole kilometres beyond', () => {
    expect(distanceParts(3.46)).toEqual({ unit: 'km', value: 3.5 });
    expect(distanceParts(12.6)).toEqual({ unit: 'km', value: 13 });
  });
});
