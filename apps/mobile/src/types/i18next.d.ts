import type enIN from '../locales/en-IN.json';

/**
 * Types every `t('...')` key against the English catalog: a typo or a key missing from en-IN fails
 * type checking. `src/lib/i18n.ts` checks that hi-IN has the same shape, and the catalog test checks
 * that neither has extra keys.
 */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof enIN };
    returnNull: false;
  }
}
