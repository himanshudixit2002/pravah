import {
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import {
  normalizeCandidates,
  type BlocklistCandidate,
  type BlocklistEntry,
  type BlocklistFilter,
  type BlocklistMatch,
  type NewBlocklistEntry,
} from '../../domain/blocklist';
import {
  type AdminWriteMeta,
  type BlocklistLookup,
  type BlocklistRepository,
  type RiskResolutionResult,
  type RiskSignalRepository,
  type RiskSignalSink,
} from '../../domain/ports';
import {
  validateNewRiskSignal,
  type NewRiskSignal,
  type RiskSignal,
  type RiskSignalFilter,
} from '../../domain/risk-signal';
import {
  asPlatformAdminClientLike,
  decodeKeyset,
  encodeKeyset,
  exactlyOne,
  many,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import { z } from 'zod';
import {
  BlocklistRowSchema,
  ResolutionRowSchema,
  RiskSignalRowSchema,
  toBlocklistEntry,
  toBlocklistMatch,
  toRiskSignal,
} from './rows';

const MovedRowSchema = z.number().int().nonnegative();

/**
 * `RiskSignalSink` for rewards and engagement: `admin_record_risk_signal` with a **service-role**
 * client (the function refuses every other role). Validated here first so a bad signal fails fast
 * with field errors instead of a constraint violation.
 */
export class SupabaseRiskSignalSink implements RiskSignalSink {
  private readonly client: PlatformAdminClientLike;

  constructor(serviceClient: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(serviceClient);
  }

  async record(signal: NewRiskSignal): AsyncResult<RiskSignal> {
    const valid = validateNewRiskSignal(signal);
    if (!valid.ok) return valid;
    const v = valid.value;
    const row = await exactlyOne(
      this.client.rpc('admin_record_risk_signal', {
        p_organization_id: v.organizationId,
        p_kind: v.kind,
        p_subject_type: v.subjectType,
        p_subject_id: v.subjectId,
        p_customer_id: v.customerId,
        p_score: v.score,
        p_details: v.details,
        p_source: v.source,
        p_dedupe_key: v.dedupeKey,
      }),
      RiskSignalRowSchema,
      'admin_record_risk_signal',
    );
    return row.ok ? ok(toRiskSignal(row.value)) : row;
  }
}

export class SupabaseRiskSignalRepository implements RiskSignalRepository {
  private readonly client: PlatformAdminClientLike;

  /**
   * `client`: the admin's session client (triage). `serviceClient`: the worker's client for the
   * `CustomerMerged` repoint; without it `repointCustomers` uses `client`, which must then be the
   * service role.
   */
  constructor(
    client: PlatformAdminClient,
    private readonly serviceClient?: PlatformAdminClient,
  ) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(filter: RiskSignalFilter, page: PageRequest): AsyncResult<Page<RiskSignal>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_risk_signals', {
        p_status: filter.status ?? null,
        p_kind: filter.kind ?? null,
        p_organization_id: filter.organizationId ?? null,
        p_min_score: filter.minScore ?? null,
        p_id: null,
        p_cursor_score: cursor.value?.rank ?? null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      RiskSignalRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toRiskSignal), page.limit, (s) =>
        encodeKeyset(s.score, s.createdAt, s.id),
      ),
    );
  }

  async findById(id: string): AsyncResult<RiskSignal | null> {
    const rows = await many(
      this.client.rpc('admin_list_risk_signals', { p_status: null, p_id: id, p_limit: 1 }),
      RiskSignalRowSchema,
    );
    if (!rows.ok) return rows;
    const [row] = rows.value;
    return ok(row === undefined ? null : toRiskSignal(row));
  }

  async resolve(
    resolved: RiskSignal,
    blocks: readonly NewBlocklistEntry[],
    meta: AdminWriteMeta,
  ): AsyncResult<RiskResolutionResult> {
    const row = await exactlyOne(
      this.client.rpc('admin_resolve_risk_signal', {
        p_signal_id: resolved.id,
        p_resolution: resolved.status,
        p_note: resolved.resolutionNote,
        p_block: blocks.map((b) => ({
          kind: b.kind,
          value: b.value,
          expiresAt: b.expiresAt?.toISOString() ?? null,
        })),
        p_correlation_id: meta.correlationId,
      }),
      ResolutionRowSchema,
      'admin_resolve_risk_signal',
    );
    if (!row.ok) return row;
    return ok({
      signal: toRiskSignal(row.value.signal),
      entries: row.value.entries.map(toBlocklistEntry),
    });
  }

  async repointCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    merged: readonly CustomerId[],
  ): AsyncResult<number> {
    const client =
      this.serviceClient === undefined
        ? this.client
        : asPlatformAdminClientLike(this.serviceClient);
    const moved = await exactlyOne(
      client.rpc('admin_repoint_merged_customers', {
        p_org: organizationId,
        p_survivor: survivor,
        p_merged: [...merged],
      }),
      MovedRowSchema,
      'admin_repoint_merged_customers',
    );
    return moved.ok ? ok(moved.value) : moved;
  }
}

/**
 * `BlocklistLookup` for rewards and engagement anti-fraud: `admin_blocklist_match` with a
 * **service-role** client (or a platform admin's). Candidates are normalised and deduplicated
 * here as well, so invalid ones never reach the database.
 */
export class SupabaseBlocklistLookup implements BlocklistLookup {
  private readonly client: PlatformAdminClientLike;

  constructor(serviceClient: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(serviceClient);
  }

  async match(candidates: readonly BlocklistCandidate[]): AsyncResult<readonly BlocklistMatch[]> {
    const normalised = normalizeCandidates(candidates);
    if (normalised.length === 0) return ok([]);
    const rows = await many(
      this.client.rpc('admin_blocklist_match', {
        p_candidates: normalised.map((c) => ({ kind: c.kind, value: c.value })),
      }),
      BlocklistRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toBlocklistMatch)) : rows;
  }
}

export class SupabaseBlocklistRepository implements BlocklistRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(filter: BlocklistFilter, page: PageRequest): AsyncResult<Page<BlocklistEntry>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_blocklist', {
        p_kind: filter.kind ?? null,
        p_query: filter.query ?? null,
        p_include_expired: filter.includeExpired ?? false,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      BlocklistRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toBlocklistEntry), page.limit, (e) =>
        encodeKeyset(null, e.createdAt, e.id),
      ),
    );
  }

  async findById(id: string): AsyncResult<BlocklistEntry | null> {
    // Admins read the table under RLS; the list function pages, so a direct lookup is simpler here.
    const rows = await many(
      this.client.from('blocklist_entries').select('*').eq('id', id),
      BlocklistRowSchema,
    );
    if (!rows.ok) return rows;
    const [row] = rows.value;
    return ok(row === undefined ? null : toBlocklistEntry(row));
  }

  /** Manual entries; entries tied to a risk signal come from `RiskSignalRepository.resolve`. */
  async add(entry: NewBlocklistEntry, meta: AdminWriteMeta): AsyncResult<BlocklistEntry> {
    const row = await exactlyOne(
      this.client.rpc('admin_add_to_blocklist', {
        p_kind: entry.kind,
        p_value: entry.value,
        p_reason: entry.reason,
        p_expires_at: entry.expiresAt?.toISOString() ?? null,
        p_correlation_id: meta.correlationId,
      }),
      BlocklistRowSchema,
      'admin_add_to_blocklist',
    );
    return row.ok ? ok(toBlocklistEntry(row.value)) : row;
  }

  async remove(id: string, reason: string, meta: AdminWriteMeta): AsyncResult<BlocklistEntry> {
    const row = await exactlyOne(
      this.client.rpc('admin_remove_from_blocklist', {
        p_id: id,
        p_reason: reason,
        p_correlation_id: meta.correlationId,
      }),
      BlocklistRowSchema,
      'admin_remove_from_blocklist',
    );
    return row.ok ? ok(toBlocklistEntry(row.value)) : row;
  }
}
