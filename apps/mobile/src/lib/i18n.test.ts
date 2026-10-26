import enIN from '../locales/en-IN.json';
import hiIN from '../locales/hi-IN.json';
import { InMemoryKeyValueStorage } from './key-value-storage';
import { createI18n, detectLocale, readStoredLocale, storeLocale } from './i18n';
import { STORAGE_KEYS } from './storage-keys';

/** Every leaf key with its interpolation variables, e.g. `errors.code -> {code}`. */
function leaves(catalog: object, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  const entries: [string, unknown][] = Object.entries(catalog);
  for (const [key, value] of entries) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string') {
      const variables = [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
      out.set(path, variables.join(','));
    } else if (typeof value === 'object' && value !== null) {
      for (const [leaf, variables] of leaves(value, path)) out.set(leaf, variables);
    }
  }
  return out;
}

describe('catalogs', () => {
  it('have the same keys and the same interpolation variables in English and Hindi', () => {
    const english = leaves(enIN);
    const hindi = leaves(hiIN);

    expect([...hindi.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [key, variables] of english) expect([key, hindi.get(key)]).toEqual([key, variables]);
  });

  it('have no empty strings', () => {
    for (const catalog of [enIN, hiIN]) {
      for (const key of leaves(catalog).keys()) {
        const value = key
          .split('.')
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], catalog);
        expect([key, typeof value === 'string' && value.trim().length > 0]).toEqual([key, true]);
      }
    }
  });
});

describe('detectLocale', () => {
  it('prefers an exact tag, then the language in any region, then English (India)', () => {
    expect(detectLocale([{ languageTag: 'hi-IN', languageCode: 'hi' }])).toBe('hi-IN');
    expect(detectLocale([{ languageTag: 'hi-Latn', languageCode: 'hi' }])).toBe('hi-IN');
    expect(
      detectLocale([
        { languageTag: 'ta-IN', languageCode: 'ta' },
        { languageTag: 'en-GB', languageCode: 'en' },
      ]),
    ).toBe('en-IN');
    expect(detectLocale([{ languageTag: 'fr-FR', languageCode: 'fr' }])).toBe('en-IN');
    expect(detectLocale([])).toBe('en-IN');
  });
});

describe('i18n instance', () => {
  it('translates and interpolates in the chosen language and falls back to English', async () => {
    const hindi = await createI18n('hi-IN');
    expect(hindi.t('mode.switched', { mode: 'व्यवसाय' })).toBe('व्यवसाय मोड पर बदल गया');

    const english = await createI18n('en-IN');
    expect(english.t('errors.code', { code: 'NETWORK' })).toBe('Error code: NETWORK');
  });

  it('stores the chosen language and ignores unknown values', async () => {
    const storage = new InMemoryKeyValueStorage();
    expect(await readStoredLocale(storage)).toBeNull();
    await storeLocale(storage, 'hi-IN');
    expect(await readStoredLocale(storage)).toBe('hi-IN');
    await storage.setItem(STORAGE_KEYS.locale, 'fr-FR');
    expect(await readStoredLocale(storage)).toBeNull();
  });
});
