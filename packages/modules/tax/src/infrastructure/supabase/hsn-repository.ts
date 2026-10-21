import { ok, type AsyncResult } from '@pravah/kernel';
import { normalizeHsnCode, type HsnEntry } from '../../domain/hsn';
import { type HsnRepository } from '../../domain/ports';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { HsnRowSchema, parseRow, parseRows, toHsnEntry } from './rows';

const COLUMNS = 'code, description, default_rate_bp, default_cess_bp, is_service, chapter';

/** `hsn_master` is readable by everyone; suggestions rank in SQL (`tax_suggest_hsn`). */
export class SupabaseHsnRepository implements HsnRepository {
  constructor(private readonly db: SupabaseLike) {}

  async findByCode(code: string): AsyncResult<HsnEntry | null> {
    const normalized = normalizeHsnCode(code);
    if (!normalized.ok) return normalized;
    const { data, error } = await this.db
      .from(TABLES.hsnMaster)
      .select(COLUMNS)
      .eq('code', normalized.value)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null) return ok(null);
    const row = parseRow(HsnRowSchema, data);
    return row.ok ? ok(toHsnEntry(row.value)) : row;
  }

  async findByCodes(codes: readonly string[]): AsyncResult<readonly HsnEntry[]> {
    if (codes.length === 0) return ok([]);
    const wanted = [...new Set(codes.map((c) => c.replace(/\s+/g, '')))];
    const { data, error } = await this.db
      .from(TABLES.hsnMaster)
      .select(COLUMNS)
      .in('code', wanted)
      .order('code');
    if (error) return failed(error);
    const rows = parseRows(HsnRowSchema, data);
    return rows.ok ? ok(rows.value.map(toHsnEntry)) : rows;
  }

  async suggest(query: string, limit: number): AsyncResult<readonly HsnEntry[]> {
    if (query.trim() === '') return ok([]);
    const { data, error } = await this.db.rpc(FUNCTIONS.suggestHsn, {
      p_query: query,
      p_limit: limit,
    });
    if (error) return failed(error);
    const rows = parseRows(HsnRowSchema, data);
    return rows.ok ? ok(rows.value.map(toHsnEntry)) : rows;
  }
}
