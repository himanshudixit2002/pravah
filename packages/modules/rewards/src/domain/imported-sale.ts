import { Money, Phone, type OrganizationId } from '@pravah/kernel';
import { parseCsv } from './csv';
import { parseIsoDate } from './time';
import { type ClaimId, type ImportedSaleId } from './types';

/**
 * Sales a business imports from other billing software so uploaded-invoice claims can be auto-matched:
 * a claim and an imported sale match when their fingerprints (organization, invoice number, amount,
 * date: the sales algorithm) are equal.
 */
export interface ImportedSaleProps {
  readonly id: ImportedSaleId;
  readonly organizationId: OrganizationId;
  readonly invoiceNumber: string;
  readonly amount: Money;
  /** `YYYY-MM-DD`. */
  readonly soldOn: string;
  readonly customerPhone: string | null;
  readonly fingerprint: string;
  readonly matchedClaimId: ClaimId | null;
  readonly createdAt: Date;
}

export interface ImportedSaleRow {
  readonly rowNumber: number;
  readonly invoiceNumber: string;
  readonly amount: Money;
  readonly soldOn: string;
  readonly customerPhone: string | null;
}

export interface ImportRowError {
  readonly rowNumber: number;
  readonly message: string;
}

export const IMPORT_MAX_ROWS = 20_000;
export const IMPORT_COLUMNS = ['invoice_number', 'amount', 'date', 'customer_phone'] as const;

const AMOUNT_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const DMY_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** `YYYY-MM-DD` or Indian `DD/MM/YYYY` to `YYYY-MM-DD`. */
export function normalizeSaleDate(raw: string): string | null {
  const value = raw.trim();
  const dmy = DMY_PATTERN.exec(value);
  const iso = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : value;
  return parseIsoDate(iso) ? iso : null;
}

/**
 * Parses a sales CSV with the header `invoice_number,amount,date[,customer_phone]` (amount in rupees,
 * `1234.50`; date `YYYY-MM-DD` or `DD/MM/YYYY`). Valid rows and per-row errors come back together so the
 * import can preview before committing. Duplicate invoice numbers within the file are errors.
 */
export function parseImportedSales(
  text: string,
  currency: string,
): { readonly rows: readonly ImportedSaleRow[]; readonly errors: readonly ImportRowError[] } {
  const table = parseCsv(text);
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const index = (name: string) => header.indexOf(name);
  const errors: ImportRowError[] = [];
  if (index('invoice_number') < 0 || index('amount') < 0 || index('date') < 0) {
    return { rows: [], errors: [{ rowNumber: 1, message: 'header must have invoice_number, amount and date' }] };
  }
  if (table.length - 1 > IMPORT_MAX_ROWS) {
    return { rows: [], errors: [{ rowNumber: 1, message: `at most ${IMPORT_MAX_ROWS} rows per file` }] };
  }
  const rows: ImportedSaleRow[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((cells, i) => {
    const rowNumber = i + 2;
    const cell = (name: string) => (cells[index(name)] ?? '').trim();
    const invoiceNumber = cell('invoice_number');
    const amountText = cell('amount').replace(/,/g, '');
    const soldOn = normalizeSaleDate(cell('date'));
    const phoneText = index('customer_phone') >= 0 ? cell('customer_phone') : '';
    if (invoiceNumber.length === 0 || invoiceNumber.length > 60) {
      errors.push({ rowNumber, message: 'invoice_number is required (at most 60 characters)' });
      return;
    }
    if (!AMOUNT_PATTERN.test(amountText) || Number(amountText) <= 0) {
      errors.push({ rowNumber, message: 'amount must be a positive number with at most 2 decimals' });
      return;
    }
    if (soldOn === null) {
      errors.push({ rowNumber, message: 'date must be YYYY-MM-DD or DD/MM/YYYY' });
      return;
    }
    let customerPhone: string | null = null;
    if (phoneText !== '') {
      const phone = Phone.create(phoneText);
      if (!phone.ok) {
        errors.push({ rowNumber, message: 'customer_phone is not a valid phone number' });
        return;
      }
      customerPhone = phone.value.e164;
    }
    const key = invoiceNumber.toUpperCase();
    if (seen.has(key)) {
      errors.push({ rowNumber, message: `invoice ${invoiceNumber} appears twice in the file` });
      return;
    }
    seen.add(key);
    rows.push({ rowNumber, invoiceNumber, amount: Money.fromMajor(amountText, currency), soldOn, customerPhone });
  });
  return { rows, errors };
}
