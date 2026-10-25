import { type Result, err, ok } from '@pravah/kernel';
import { type CustomerProps } from './customer';
import { type CsvTable } from './csv';
import { CustomerErrors } from './errors';
import {
  mergeConsent,
  normalizeTags,
  validateProfile,
  type CustomerProfileInput,
  type NormalizedProfile,
} from './profile';
import { type CustomerStats } from './stats';
import { type ConsentPatch } from './types';

/** Accepted header names (case-insensitive, spaces or dashes may replace underscores). */
export const IMPORT_COLUMNS = [
  'display_name',
  'phone',
  'email',
  'gstin',
  'is_b2b',
  'birthday',
  'tags',
  'notes',
  'consent_marketing',
  'consent_whatsapp',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export const EXPORT_COLUMNS = [
  ...IMPORT_COLUMNS,
  'id',
  'source',
  'linked',
  'visit_count',
  'lifetime_spend',
  'outstanding',
  'first_purchase_at',
  'last_purchase_at',
  'created_at',
] as const;

export const IMPORT_MAX_ROWS = 5000;

export interface ImportRow {
  /** 1-based, counting the header as row 1 so it matches what a spreadsheet shows. */
  readonly rowNumber: number;
  readonly profile: NormalizedProfile | null;
  /** Only the consent flags the file actually stated; an update keeps the rest untouched. */
  readonly explicitConsent: ConsentPatch;
  readonly errors: readonly string[];
}

export interface ImportParse {
  readonly rows: readonly ImportRow[];
  readonly validCount: number;
  readonly invalidCount: number;
}

/** A cell starting with one of these runs as a formula when the export is opened in a spreadsheet. */
const FORMULA_START = /^'*[=+\-@\t\r]/;
const ESCAPED_FORMULA_START = /^'+[=+\-@\t\r]/;

/**
 * CSV injection guard for free-text export cells: a leading apostrophe makes spreadsheets show the
 * value as text. Values that already start with apostrophes before a formula character get one more,
 * so `fromSpreadsheetSafe` restores every value exactly.
 */
export function spreadsheetSafe(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Undoes `spreadsheetSafe`, so an exported file imports back unchanged. */
export function fromSpreadsheetSafe(value: string): string {
  return ESCAPED_FORMULA_START.test(value) ? value.slice(1) : value;
}

function detail(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function parseBoolean(raw: string): boolean | null | undefined {
  const v = raw.trim().toLowerCase();
  if (v.length === 0) return undefined;
  if (['true', 'yes', 'y', '1'].includes(v)) return true;
  if (['false', 'no', 'n', '0'].includes(v)) return false;
  return null;
}

/** Validates headers and every row; rows never throw, each carries its own errors. */
export function parseImportTable(
  table: CsvTable,
  maxRows: number = IMPORT_MAX_ROWS,
): Result<ImportParse> {
  const headers = table.headers.map(normalizeHeader);
  const columns = new Map<ImportColumn, number>();
  const unknown: string[] = [];
  headers.forEach((h, index) => {
    if ((IMPORT_COLUMNS as readonly string[]).includes(h)) columns.set(h as ImportColumn, index);
    else unknown.push(h);
  });
  if (!columns.has('display_name')) {
    return err(CustomerErrors.ImportInvalid({ reason: 'missing display_name column', unknown }));
  }
  if (!columns.has('phone') && !columns.has('email')) {
    return err(CustomerErrors.ImportInvalid({ reason: 'need a phone or email column' }));
  }
  if (table.rows.length > maxRows) {
    return err(CustomerErrors.ImportTooLarge({ rows: table.rows.length, max: maxRows }));
  }
  const cell = (row: readonly string[], column: ImportColumn): string | undefined => {
    const index = columns.get(column);
    const value = index === undefined ? undefined : row[index];
    return value === undefined ? undefined : fromSpreadsheetSafe(value);
  };
  const seenContacts = new Set<string>();
  const rows: ImportRow[] = [];
  let validCount = 0;
  table.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const errors: string[] = [];
    if (row.length > headers.length) errors.push('more cells than headers');
    const isB2b = parseBoolean(cell(row, 'is_b2b') ?? '');
    if (isB2b === null) errors.push('is_b2b: expected yes/no');
    const marketing = parseBoolean(cell(row, 'consent_marketing') ?? '');
    if (marketing === null) errors.push('consent_marketing: expected yes/no');
    const whatsapp = parseBoolean(cell(row, 'consent_whatsapp') ?? '');
    if (whatsapp === null) errors.push('consent_whatsapp: expected yes/no');
    const tagsCell = cell(row, 'tags');
    const explicitConsent: ConsentPatch = {
      ...(marketing === null || marketing === undefined ? {} : { marketing }),
      ...(whatsapp === null || whatsapp === undefined ? {} : { whatsapp }),
    };
    const input: CustomerProfileInput = {
      displayName: cell(row, 'display_name') ?? '',
      phone: cell(row, 'phone') ?? null,
      email: cell(row, 'email') ?? null,
      gstin: cell(row, 'gstin') ?? null,
      birthday: cell(row, 'birthday') ?? null,
      notes: cell(row, 'notes') ?? null,
      tags: tagsCell === undefined ? [] : tagsCell.split(/[;|]/),
      ...(isB2b === null || isB2b === undefined ? {} : { isB2b }),
      consent: explicitConsent,
    };
    const profile = validateProfile(input);
    if (!profile.ok) {
      errors.push(
        `${detail(profile.error.details.field, 'row')}: ${detail(profile.error.details.reason, profile.error.message)}`,
      );
    } else {
      if (profile.value.phone === null && profile.value.email === null) {
        errors.push('phone or email is required');
      }
      for (const contact of [profile.value.phone, profile.value.email]) {
        if (contact === null) continue;
        if (seenContacts.has(contact)) errors.push(`duplicate in file: ${contact}`);
        seenContacts.add(contact);
      }
    }
    const valid = errors.length === 0 && profile.ok;
    if (valid) validCount += 1;
    rows.push({ rowNumber, profile: valid ? profile.value : null, explicitConsent, errors });
  });
  return ok({ rows, validCount, invalidCount: rows.length - validCount });
}

/**
 * What an import does to a customer it matched by phone or email: incoming values win where the file
 * has them, blanks keep what the business already knew, tags are the union, B2B never flips back to
 * false, and consent changes only for the flags the file stated. `customers_upsert_import` mirrors this.
 */
export function applyImportUpdate(
  existing: NormalizedProfile,
  incoming: NormalizedProfile,
  explicitConsent: ConsentPatch,
): Result<NormalizedProfile> {
  const tags = normalizeTags([...existing.tags, ...incoming.tags]);
  if (!tags.ok) return tags;
  return ok({
    displayName: incoming.displayName,
    phone: incoming.phone ?? existing.phone,
    email: incoming.email ?? existing.email,
    gstin: incoming.gstin ?? existing.gstin,
    isB2b: existing.isB2b || incoming.isB2b,
    birthday: incoming.birthday ?? existing.birthday,
    tags: tags.value,
    notes: incoming.notes ?? existing.notes,
    consent: mergeConsent(existing.consent, explicitConsent),
  });
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

/**
 * One export row in `EXPORT_COLUMNS` order. Money is in major units ("1234.50"). Free text a business or
 * an import typed (name, email, tags, notes) goes through `spreadsheetSafe`; phones are E.164 digits.
 */
export function customerToExportRow(
  customer: CustomerProps,
  stats: CustomerStats | null,
): string[] {
  return [
    spreadsheetSafe(customer.displayName),
    customer.phone ?? '',
    spreadsheetSafe(customer.email ?? ''),
    customer.gstin ?? '',
    yesNo(customer.isB2b),
    customer.birthday ?? '',
    spreadsheetSafe(customer.tags.join(';')),
    spreadsheetSafe(customer.notes ?? ''),
    yesNo(customer.consent.marketing),
    yesNo(customer.consent.whatsapp),
    customer.id,
    customer.source,
    yesNo(customer.userId !== null),
    String(stats?.visitCount ?? 0),
    stats?.lifetimeSpend.toMajorString() ?? '0.00',
    stats?.outstanding.toMajorString() ?? '0.00',
    stats?.firstPurchaseAt?.toISOString() ?? '',
    stats?.lastPurchaseAt?.toISOString() ?? '',
    customer.createdAt.toISOString(),
  ];
}
