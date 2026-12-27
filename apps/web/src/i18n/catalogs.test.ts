import { AccountingErrors } from '@pravah/accounting';
import { AuditErrors } from '@pravah/audit';
import { BillingErrors } from '@pravah/billing-plans';
import { CatalogErrors } from '@pravah/catalog';
import { CustomerErrors } from '@pravah/customers';
import { FileErrors } from '@pravah/files';
import { IdentityErrors } from '@pravah/identity-access';
import { InventoryErrors } from '@pravah/inventory';
import { CommonErrors, FEATURE_KEYS, LIMIT_KEYS } from '@pravah/kernel';
import { NotificationErrors } from '@pravah/notifications';
import { OrganizationErrors } from '@pravah/organizations';
import { PlatformAdminErrors } from '@pravah/platform-admin';
import { ReportingErrors } from '@pravah/reporting';
import { TaxErrors } from '@pravah/tax';
import { describe, expect, it } from 'vitest';
import en from '../../messages/en-IN.json';
import hi from '../../messages/hi-IN.json';

type Tree = { readonly [key: string]: string | Tree };

function keysOf(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}/${key}` : key;
    return typeof value === 'string' ? [path] : [path, ...keysOf(value, path)];
  });
}

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const result = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') result.set(path, value);
    else for (const [nested, text] of leaves(value, path)) result.set(nested, text);
  }
  return result;
}

const english = leaves(en);
const hindi = leaves(hi);
/** ICU arguments (`{name}`, `{count, plural, ...}`), not the text inside plural branches. */
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\s*[,}]/g)].map((m) => m[1]).sort();
const withoutArguments = (text: string) => text.replace(/\{\w+\}/g, '');
/** Acronyms Hindi UIs keep in Latin script (`UPI`, `GSTIN`, `API`); words with lowercase letters stay. */
const withoutAcronyms = (text: string) => text.replace(/\b[A-Z][A-Z0-9]+\b/g, '');

describe('message catalogs', () => {
  it('have exactly the same keys in every locale', () => {
    expect([...hindi.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('use no dots inside keys (next-intl reads a dot as nesting)', () => {
    expect(keysOf(en).filter((path) => path.split('/').some((key) => key.includes('.')))).toEqual(
      [],
    );
  });

  it('label every plan feature and limit (feature keys like `accounting.full` nest)', () => {
    const missing = [
      ...FEATURE_KEYS.map((key) => `dashboard.features.${key}`),
      ...LIMIT_KEYS.map((key) => `dashboard.limits.${key}`),
    ].filter((path) => !english.has(path));
    expect(missing).toEqual([]);
  });

  it('keep the same placeholders in every translation', () => {
    for (const [key, text] of english) {
      expect(placeholders(hindi.get(key) ?? ''), key).toEqual(placeholders(text));
    }
  });

  it('are really translated: Hindi strings use Devanagari (language names and acronyms aside)', () => {
    const exempt = new Set(['common.locale.names.en-IN', 'common.locale.names.hi-IN']);
    for (const [key, text] of hindi) {
      if (exempt.has(key) || !/\p{L}/u.test(withoutAcronyms(withoutArguments(text)))) continue;
      expect(text, key).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('translate every error code of every wired module', () => {
    const groups = [
      CommonErrors,
      IdentityErrors,
      OrganizationErrors,
      BillingErrors,
      NotificationErrors,
      AuditErrors,
      FileErrors,
      CatalogErrors,
      CustomerErrors,
      TaxErrors,
      AccountingErrors,
      InventoryErrors,
      ReportingErrors,
      PlatformAdminErrors,
    ];
    const missing: string[] = [];
    for (const group of groups) {
      for (const factory of Object.values(group)) {
        if (typeof factory !== 'function') continue;
        const { code } = factory();
        if (!(code in en.errors) || !(code in hi.errors)) missing.push(code);
      }
    }
    expect(missing).toEqual([]);
  });
});
