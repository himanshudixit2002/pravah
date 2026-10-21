import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { Customer } from '../../domain/customer';
import { CustomerErrors } from '../../domain/errors';
import { type SegmentPreview, type SegmentRepository } from '../../domain/ports';
import { Segment } from '../../domain/segment';
import { type SegmentConditions } from '../../domain/segment-dsl';
import { type SegmentId } from '../../domain/types';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import {
  CustomerUserRowSchema,
  SEGMENT_COLUMNS,
  SegmentPreviewResultSchema,
  SegmentRowSchema,
  customerIdOf,
  parseRow,
  parseRows,
  segmentToRow,
  toCustomerProps,
  toSegmentProps,
  type SegmentRow,
} from './rows';

const UNIQUE = { unique: CustomerErrors.SegmentDuplicate };

function rehydrate(rows: readonly SegmentRow[]): Result<Segment[]> {
  const out: Segment[] = [];
  for (const row of rows) {
    const props = toSegmentProps(row);
    if (!props.ok) return props;
    out.push(Segment.rehydrate(props.value));
  }
  return ok(out);
}

/** Segment rows go through RLS; membership and previews run the SQL translation of the DSL server-side. */
export class SupabaseSegmentRepository implements SegmentRepository {
  constructor(private readonly db: SupabaseLike) {}

  async insert(segment: Segment): AsyncResult<void> {
    const row = segmentToRow(segment.snapshot());
    const { error } = await this.db.from(TABLES.segments).insert({
      id: row.id,
      organization_id: row.organization_id,
      key: row.key,
      name: row.name,
      conditions: row.conditions,
      is_system: row.is_system,
    });
    return error ? failed(error, UNIQUE) : ok();
  }

  async findById(organizationId: OrganizationId, id: SegmentId): AsyncResult<Segment | null> {
    const { data, error } = await this.db
      .from(TABLES.segments)
      .select(SEGMENT_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('id', id)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const row = parseRow(SegmentRowSchema, data);
    if (!row.ok) return row;
    const segments = rehydrate([row.value]);
    return segments.ok ? ok(segments.value[0] ?? null) : segments;
  }

  async save(segment: Segment): AsyncResult<Segment> {
    const s = segment.snapshot();
    const { data, error } = await this.db
      .from(TABLES.segments)
      .update({
        name: s.name,
        conditions: s.conditions,
        deleted_at: s.deletedAt === null ? null : s.deletedAt.toISOString(),
      })
      .eq('organization_id', s.organizationId)
      .eq('id', s.id)
      .eq('version', s.version)
      .select(SEGMENT_COLUMNS);
    if (error) return failed(error, UNIQUE);
    const rows = parseRows(SegmentRowSchema, data);
    if (!rows.ok) return rows;
    if (rows.value.length === 0) {
      const current = await this.findById(s.organizationId, s.id);
      if (!current.ok) return current;
      if (current.value === null) return err(CustomerErrors.SegmentNotFound({ segmentId: s.id }));
      return err(
        CommonErrors.Conflict({
          segmentId: s.id,
          expectedVersion: s.version,
          actualVersion: current.value.version,
        }),
      );
    }
    const segments = rehydrate(rows.value);
    if (!segments.ok) return segments;
    const saved = segments.value[0];
    return saved === undefined
      ? err(CustomerErrors.SegmentNotFound({ segmentId: s.id }))
      : ok(saved);
  }

  async listForOrganization(organizationId: OrganizationId): AsyncResult<Segment[]> {
    const { data, error } = await this.db
      .from(TABLES.segments)
      .select(SEGMENT_COLUMNS)
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (error) return failed(error);
    const rows = parseRows(SegmentRowSchema, data);
    return rows.ok ? rehydrate(rows.value) : rows;
  }

  async preview(
    organizationId: OrganizationId,
    conditions: SegmentConditions,
    sampleSize: number,
  ): AsyncResult<SegmentPreview> {
    const { data, error } = await this.db.rpc(FUNCTIONS.segmentPreview, {
      p_org: organizationId,
      p_conditions: conditions,
      p_sample: sampleSize,
    });
    if (error) return failed(error);
    const result = parseRow(SegmentPreviewResultSchema, data);
    if (!result.ok) return result;
    return ok({
      count: result.value.count,
      sample: result.value.sample.map((r) => Customer.rehydrate(toCustomerProps(r))),
    });
  }

  async membersOf(organizationId: OrganizationId, segmentId: SegmentId): AsyncResult<CustomerId[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.inSegment, {
      p_org: organizationId,
      p_segment_id: segmentId,
    });
    if (error) return failed(error);
    const rows = parseRows(CustomerUserRowSchema.pick({ customer_id: true }), data);
    return rows.ok ? ok(rows.value.map((r) => customerIdOf(r.customer_id))) : rows;
  }
}
