import { err, ok, type AsyncResult, type Result, type UserId } from '@pravah/kernel';
import { type DataExportJob, PENDING_EXPORT_STATUSES } from '../../domain/data-export-job';
import { IdentityErrors } from '../../domain/errors';
import { type DataExportJobRepository } from '../../domain/ports';
import { type DataExportJobId } from '../../domain/types';
import {
  asClientLike,
  type IdentityClient,
  type PostgrestResponse,
  type SupabaseClientLike,
} from './client';
import { mapPostgrestError } from './errors';
import {
  DataExportJobRowSchema,
  exportJobFromRow,
  exportJobToColumns,
  parseRow,
  parseRows,
} from './rows';

const TABLE = 'data_export_jobs';

/** Users insert through `identity_request_data_export`; the worker (service role) updates rows directly. */
export class SupabaseDataExportJobRepository implements DataExportJobRepository {
  private readonly client: SupabaseClientLike;

  constructor(client: IdentityClient) {
    this.client = asClientLike(client);
  }

  async findById(jobId: DataExportJobId): AsyncResult<DataExportJob | null> {
    const response = await this.client.from(TABLE).select('*').eq('id', jobId).maybeSingle();
    return this.optional(response);
  }

  async findPendingForUser(userId: UserId): AsyncResult<DataExportJob | null> {
    const response = await this.client
      .from(TABLE)
      .select('*')
      .eq('user_id', userId)
      .in('status', PENDING_EXPORT_STATUSES)
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return this.optional(response);
  }

  async listForUser(userId: UserId, limit: number): AsyncResult<readonly DataExportJob[]> {
    const response = await this.client
      .from(TABLE)
      .select('*')
      .eq('user_id', userId)
      .order('requested_at', { ascending: false })
      .limit(limit);
    return this.many(response);
  }

  async request(_job: DataExportJob): AsyncResult<DataExportJob> {
    // The function dedupes pending requests and stamps `user_id` from auth.uid(), never from input.
    const response = await this.client.rpc('identity_request_data_export');
    if (response.error) return err(mapPostgrestError(response.error));
    return this.job(response.data);
  }

  async update(job: DataExportJob): AsyncResult<DataExportJob> {
    const response = await this.client
      .from(TABLE)
      .update(exportJobToColumns(job))
      .eq('id', job.id)
      .select('*')
      .maybeSingle();
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null) return err(IdentityErrors.DataExportJobNotFound({ jobId: job.id }));
    return this.job(response.data);
  }

  async listQueued(limit: number): AsyncResult<readonly DataExportJob[]> {
    const response = await this.client
      .from(TABLE)
      .select('*')
      .eq('status', 'queued')
      .order('requested_at', { ascending: true })
      .limit(limit);
    return this.many(response);
  }

  private job(raw: unknown): Result<DataExportJob> {
    const row = parseRow(DataExportJobRowSchema, raw, TABLE);
    return row.ok ? ok(exportJobFromRow(row.value)) : row;
  }

  private optional(response: PostgrestResponse): Result<DataExportJob | null> {
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null || response.data === undefined) return ok(null);
    return this.job(response.data);
  }

  private many(response: PostgrestResponse): Result<readonly DataExportJob[]> {
    if (response.error) return err(mapPostgrestError(response.error));
    const rows = parseRows(DataExportJobRowSchema, response.data ?? [], TABLE);
    return rows.ok ? ok(rows.value.map(exportJobFromRow)) : rows;
  }
}
