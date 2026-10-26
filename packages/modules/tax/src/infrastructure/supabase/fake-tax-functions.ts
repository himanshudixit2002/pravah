import { suggestHsn, type HsnEntry } from '../../domain/hsn';
import { previousDay } from '../../domain/iso-date';
import { LEDGER_CURRENCY } from '../../domain/ledger-currency';
import { FUNCTIONS, TABLES } from './client';

/** A table row as PostgREST would return it. */
export type Row = Record<string, unknown>;

export function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return value.toString();
  return JSON.stringify(value);
}

export function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = asString(a);
  const sb = asString(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** What the function emulations need from the fake database. */
export interface FakeTables {
  table(name: string): Row[];
  /** Replaces a table's rows: how a function commits its whole effect at once. */
  replace(name: string, rows: Row[]): void;
  hasTable(name: string): boolean;
  isPlatformAdmin(): boolean;
}

/**
 * The `tax_*` SQL functions, reproduced closely enough for the adapter tests: same arguments, same
 * `CODE: message` errors, and each call either commits its whole effect or none of it.
 */
export function callTaxFunction(db: FakeTables, fn: string, a: Row): unknown {
  switch (fn) {
    case FUNCTIONS.rateFor:
      return rateFor(db.table(TABLES.rateSchedule), asString(a.p_hsn_sac), asString(a.p_on));
    case FUNCTIONS.suggestHsn: {
      const rows = db.table(TABLES.hsnMaster);
      return suggestHsn(rows.map(toHsnEntry), asString(a.p_query), Number(a.p_limit)).map((e) =>
        rows.find((r) => r.code === e.code),
      );
    }
    case FUNCTIONS.adminUpsertRate: {
      requireAdmin(db);
      const result = upsertRate(db.table(TABLES.rateSchedule), a);
      db.replace(TABLES.rateSchedule, result.rows);
      return { ...result.saved };
    }
    case FUNCTIONS.adminUpsertRates:
      return upsertRates(db, a);
    case FUNCTIONS.ledgerUpsert:
      return ledgerUpsert(db.table(TABLES.ledger), a.p_entry as Row);
    case FUNCTIONS.ledgerReverse:
      return ledgerReverse(db.table(TABLES.ledger), a);
    case FUNCTIONS.counterpartyGstin: {
      const table = a.p_kind === 'customer' ? 'customers' : 'vendors';
      if (!db.hasTable(table)) return null;
      const row = db
        .table(table)
        .find((r) => r.id === a.p_id && r.organization_id === a.p_organization_id);
      return row?.gstin ?? null;
    }
    default:
      throw new Error(`FakeSupabase: unknown function ${fn}`);
  }
}

function requireAdmin(db: FakeTables): void {
  if (!db.isPlatformAdmin()) throw new Error('FORBIDDEN: platform admin only');
}

function rateFor(rows: readonly Row[], code: string, on: string): Row | null {
  let best: Row | null = null;
  for (const row of rows) {
    const hsn = asString(row.hsn_sac);
    const from = asString(row.effective_from);
    const to = row.effective_to == null ? null : asString(row.effective_to);
    if (!code.startsWith(hsn) || from > on || (to !== null && to < on)) continue;
    if (
      best === null ||
      hsn.length > asString(best.hsn_sac).length ||
      (hsn.length === asString(best.hsn_sac).length && from > asString(best.effective_from))
    ) {
      best = row;
    }
  }
  return best ? { ...best } : null;
}

/** One entry on copies of the rows; the caller commits the returned rows. */
function upsertRate(current: readonly Row[], a: Row): { rows: Row[]; saved: Row } {
  const hsn = asString(a.p_hsn_sac);
  if (!/^[0-9]{2,8}$/.test(hsn)) throw new Error(`TAX_INVALID_HSN: ${hsn}`);
  const rows = current.filter((r) => r.id !== a.p_id).map((r) => ({ ...r }));
  const from = asString(a.p_effective_from);
  const to = a.p_effective_to == null ? null : asString(a.p_effective_to);
  if (a.p_close_previous === true) {
    for (const r of rows) {
      if (r.hsn_sac === hsn && r.effective_to == null && asString(r.effective_from) < from) {
        r.effective_to = previousDay(from);
      }
    }
  }
  const clash = rows.find((r) => {
    if (r.hsn_sac !== hsn) return false;
    const rTo = r.effective_to == null ? '9999-12-31' : asString(r.effective_to);
    return asString(r.effective_from) <= (to ?? '9999-12-31') && from <= rTo;
  });
  if (clash) throw new Error(`TAX_RATE_OVERLAP: ${hsn} overlaps ${asString(clash.id)}`);
  const saved: Row = {
    id: a.p_id,
    hsn_sac: hsn,
    rate_bp: Number(a.p_rate_bp),
    cess_bp: Number(a.p_cess_bp ?? 0),
    effective_from: from,
    effective_to: to,
    description: a.p_description ?? null,
    is_service: hsn.startsWith('99'),
  };
  rows.push(saved);
  return { rows, saved };
}

function upsertRates(db: FakeTables, a: Row): Row[] {
  requireAdmin(db);
  const entries = Array.isArray(a.p_entries) ? (a.p_entries as Row[]) : [];
  if (entries.length === 0)
    throw new Error('VALIDATION_FAILED: entries must be an array of 1 to 500 rates');
  let rows = db.table(TABLES.rateSchedule);
  const saved: Row[] = [];
  for (const e of entries) {
    const step = upsertRate(rows, {
      p_id: e.id,
      p_hsn_sac: e.hsn_sac,
      p_rate_bp: e.rate_bp,
      p_cess_bp: e.cess_bp,
      p_effective_from: e.effective_from,
      p_effective_to: e.effective_to,
      p_description: e.description,
      p_close_previous: a.p_close_previous,
    });
    rows = step.rows;
    saved.push({ ...step.saved });
  }
  db.replace(TABLES.rateSchedule, rows);
  return saved;
}

function normalizeLedgerRow(entry: Row): Row {
  const numeric = (v: unknown) => Number(v);
  return {
    ...entry,
    taxable_minor: numeric(entry.taxable_minor),
    cgst_minor: numeric(entry.cgst_minor),
    sgst_minor: numeric(entry.sgst_minor),
    igst_minor: numeric(entry.igst_minor),
    cess_minor: numeric(entry.cess_minor),
    total_minor: numeric(entry.total_minor),
    rate_buckets: (entry.rate_buckets as Row[]).map((b) => ({
      ...b,
      rate_bp: numeric(b.rate_bp),
      taxable_minor: numeric(b.taxable_minor),
      cgst_minor: numeric(b.cgst_minor),
      sgst_minor: numeric(b.sgst_minor),
      igst_minor: numeric(b.igst_minor),
      cess_minor: numeric(b.cess_minor),
    })),
    hsn_lines: (entry.hsn_lines as Row[]).map((l) => ({
      ...l,
      quantity_scaled: l.quantity_scaled == null ? null : numeric(l.quantity_scaled),
      taxable_minor: numeric(l.taxable_minor),
      tax_minor: numeric(l.tax_minor),
    })),
  };
}

function ledgerUpsert(rows: Row[], entry: Row): Row {
  const currency = entry.currency == null ? LEDGER_CURRENCY : asString(entry.currency);
  if (currency !== LEDGER_CURRENCY) {
    throw new Error(
      `TAX_CURRENCY_MISMATCH: the GST ledger holds INR documents only, got ${currency}`,
    );
  }
  const normalized = normalizeLedgerRow(entry);
  const index = rows.findIndex(
    (r) => r.document_type === entry.document_type && r.document_id === entry.document_id,
  );
  const existing = index >= 0 ? rows[index] : undefined;
  if (existing === undefined) {
    rows.push(normalized);
    return { ...normalized };
  }
  if (existing.organization_id !== entry.organization_id) {
    throw new Error(
      `CONFLICT: ${asString(entry.document_type)} ${asString(entry.document_id)} is recorded for another organization`,
    );
  }
  const saved = {
    ...normalized,
    id: existing.id,
    reversed_by: existing.reversed_by ?? normalized.reversed_by,
  };
  rows[index] = saved;
  return { ...saved };
}

function ledgerReverse(rows: Row[], a: Row): boolean {
  if (a.p_reversed_by == null || a.p_period == null || a.p_occurred_at == null) {
    throw new Error(
      'VALIDATION_FAILED: organization, document, reversing event, period and date are required',
    );
  }
  const row = rows.find(
    (r) => r.document_type === a.p_document_type && r.document_id === a.p_document_id,
  );
  if (!row) {
    rows.push({
      id: a.p_reversed_by,
      organization_id: a.p_organization_id,
      period: a.p_period,
      document_type: a.p_document_type,
      document_id: a.p_document_id,
      document_number: a.p_document_id,
      counterparty_id: null,
      counterparty_gstin: null,
      place_of_supply: null,
      supply_category: 'exempt',
      reverse_charge: false,
      is_inter_state: false,
      taxable_minor: 0,
      cgst_minor: 0,
      sgst_minor: 0,
      igst_minor: 0,
      cess_minor: 0,
      total_minor: 0,
      currency: LEDGER_CURRENCY,
      occurred_at: a.p_occurred_at,
      rate_buckets: [],
      hsn_lines: [],
      reversed_by: a.p_reversed_by,
    });
    return true;
  }
  if (row.organization_id !== a.p_organization_id || row.reversed_by != null) return false;
  row.reversed_by = a.p_reversed_by;
  return true;
}

function toHsnEntry(row: Row): HsnEntry {
  return {
    code: asString(row.code),
    description: asString(row.description),
    defaultRateBasisPoints: BigInt(asString(row.default_rate_bp)),
    defaultCessBasisPoints: BigInt(asString(row.default_cess_bp)),
    isService: row.is_service === true,
    chapter: asString(row.chapter),
  };
}
