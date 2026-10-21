import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DocumentRef, type GstLedgerEntry } from '../../domain/gst-ledger';
import { type GstLedgerRepository } from '../../domain/ports';
import { type TaxPeriod } from '../../domain/tax-period';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { LedgerRowSchema, parseRow, parseRows, toLedgerEntry, toLedgerJson } from './rows';
import { z } from 'zod';

const COLUMNS =
  'id, organization_id, period, document_type, document_id, document_number, counterparty_id, counterparty_gstin, ' +
  'place_of_supply, supply_category, reverse_charge, is_inter_state, taxable_minor, cgst_minor, sgst_minor, igst_minor, ' +
  'cess_minor, total_minor, currency, occurred_at, rate_buckets, hsn_lines, reversed_by';

/** Writes are service-role SQL functions (handlers run in the worker); reads obey RLS for report viewers. */
export class SupabaseGstLedgerRepository implements GstLedgerRepository {
  constructor(private readonly db: SupabaseLike) {}

  async upsert(entry: GstLedgerEntry): AsyncResult<GstLedgerEntry> {
    const { data, error } = await this.db.rpc(FUNCTIONS.ledgerUpsert, {
      p_entry: toLedgerJson(entry),
    });
    if (error) return failed(error);
    const row = parseRow(LedgerRowSchema, data);
    return row.ok ? ok(toLedgerEntry(row.value)) : row;
  }

  async reverse(
    organizationId: OrganizationId,
    ref: DocumentRef,
    reversedBy: string,
  ): AsyncResult<boolean> {
    const { data, error } = await this.db.rpc(FUNCTIONS.ledgerReverse, {
      p_organization_id: organizationId,
      p_document_type: ref.documentType,
      p_document_id: ref.documentId,
      p_reversed_by: reversedBy,
    });
    if (error) return failed(error);
    const flag = parseRow(z.boolean(), data);
    return flag.ok ? ok(flag.value) : flag;
  }

  async findByDocument(
    organizationId: OrganizationId,
    ref: DocumentRef,
  ): AsyncResult<GstLedgerEntry | null> {
    const { data, error } = await this.db
      .from(TABLES.ledger)
      .select(COLUMNS)
      .eq('organization_id', organizationId)
      .eq('document_type', ref.documentType)
      .eq('document_id', ref.documentId)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null) return ok(null);
    const row = parseRow(LedgerRowSchema, data);
    return row.ok ? ok(toLedgerEntry(row.value)) : row;
  }

  async listByPeriod(
    organizationId: OrganizationId,
    period: TaxPeriod,
  ): AsyncResult<readonly GstLedgerEntry[]> {
    const { data, error } = await this.db
      .from(TABLES.ledger)
      .select(COLUMNS)
      .eq('organization_id', organizationId)
      .eq('period', period.toString())
      .order('occurred_at')
      .order('document_number');
    if (error) return failed(error);
    const rows = parseRows(LedgerRowSchema, data);
    return rows.ok ? ok(rows.value.map(toLedgerEntry)) : rows;
  }
}
