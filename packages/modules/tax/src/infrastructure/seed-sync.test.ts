import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HSN_MASTER_SEED, rateScheduleSeed } from '../domain/hsn-master-data';

const MIGRATION = resolve(
  import.meta.dirname,
  '../../../../../supabase/migrations/20261021010900_tax.sql',
);

/**
 * The in-memory adapters and the database must agree on the reference data: every master code and every
 * schedule row of the TypeScript seed appears verbatim in the migration.
 */
describe('migration seed stays in step with the TypeScript master', () => {
  const sql = readFileSync(MIGRATION, 'utf8');
  const escape = (s: string) => s.replace(/'/g, "''");

  it('inserts every HSN/SAC code with its description and default rates', () => {
    for (const s of HSN_MASTER_SEED) {
      const row = `('${s.code}', '${escape(s.description)}', ${s.rateBp}, ${s.cessBp ?? 0})`;
      expect(sql, `missing master row ${row}`).toContain(row);
    }
  });

  it('inserts every effective-dated schedule row', () => {
    for (const r of rateScheduleSeed()) {
      const to = r.effectiveTo === null ? 'null' : `'${r.effectiveTo}'`;
      const row = `('${r.hsnSac}', ${r.rateBasisPoints}, ${r.cessBasisPoints}, '${r.effectiveFrom}', ${to}, '${escape(r.description ?? '')}')`;
      expect(sql, `missing schedule row ${row}`).toContain(row);
    }
  });

  it('names the same tables and functions the adapters call', () => {
    for (const name of [
      'create table public.hsn_master',
      'create table public.gst_rate_schedule',
      'create table public.gst_ledger',
      'function public.tax_rate_for',
      'function public.tax_suggest_hsn',
      'function public.tax_admin_upsert_rate',
      'function public.tax_ledger_upsert',
      'function public.tax_ledger_reverse',
      'function public.tax_counterparty_gstin',
      'constraint gst_ledger_document_unique unique (document_type, document_id)',
    ]) {
      expect(sql).toContain(name);
    }
  });
});
