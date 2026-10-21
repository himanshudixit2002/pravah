import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { ClosureRequest } from '../../domain/closure-request';
import {
  type ClosureRequestRepository,
  type VerificationRequestRepository,
} from '../../domain/ports';
import { VerificationRequest } from '../../domain/verification-request';
import { many, mapSupabaseError, one } from './client';
import {
  ClosureRowSchema,
  VerificationRowSchema,
  toClosureProps,
  toVerificationProps,
} from './rows';

export class SupabaseVerificationRequestRepository implements VerificationRequestRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async create(request: VerificationRequest): AsyncResult<VerificationRequest> {
    const p = request.props;
    const row = await one(
      this.supabase.rpc('org_request_verification', {
        p_id: p.id,
        p_org: p.organizationId,
        p_file_ids: [...p.documentFileIds],
        p_notes: p.notes,
      }),
      VerificationRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_request_verification returned no row' }));
    return ok(VerificationRequest.rehydrate(toVerificationProps(row.value)));
  }

  async findById(id: string): AsyncResult<VerificationRequest | null> {
    const row = await one(
      this.supabase.from('verification_requests').select('*').eq('id', id).maybeSingle(),
      VerificationRowSchema,
    );
    if (!row.ok) return row;
    return ok(
      row.value === null ? null : VerificationRequest.rehydrate(toVerificationProps(row.value)),
    );
  }

  async findPending(organizationId: OrganizationId): AsyncResult<VerificationRequest | null> {
    const row = await one(
      this.supabase
        .from('verification_requests')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('status', 'pending')
        .limit(1)
        .maybeSingle(),
      VerificationRowSchema,
    );
    if (!row.ok) return row;
    return ok(
      row.value === null ? null : VerificationRequest.rehydrate(toVerificationProps(row.value)),
    );
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly VerificationRequest[]> {
    const rows = await many(
      this.supabase
        .from('verification_requests')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false }),
      VerificationRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => VerificationRequest.rehydrate(toVerificationProps(r))));
  }
}

export class SupabaseClosureRequestRepository implements ClosureRequestRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async create(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const p = request.props;
    const row = await one(
      this.supabase.rpc('org_request_closure', {
        p_id: p.id,
        p_org: p.organizationId,
        p_scheduled_for: p.scheduledFor.toISOString(),
      }),
      ClosureRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_request_closure returned no row' }));
    return ok(ClosureRequest.rehydrate(toClosureProps(row.value)));
  }

  async findById(id: string): AsyncResult<ClosureRequest | null> {
    const row = await one(
      this.supabase.from('organization_closure_requests').select('*').eq('id', id).maybeSingle(),
      ClosureRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : ClosureRequest.rehydrate(toClosureProps(row.value)));
  }

  async findPending(organizationId: OrganizationId): AsyncResult<ClosureRequest | null> {
    const row = await one(
      this.supabase
        .from('organization_closure_requests')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('status', 'pending')
        .limit(1)
        .maybeSingle(),
      ClosureRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : ClosureRequest.rehydrate(toClosureProps(row.value)));
  }

  async complete(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const p = request.props;
    const row = await one(
      this.supabase.rpc('org_complete_closure', {
        p_request_id: p.id,
        p_export_file_id: p.exportFileId,
      }),
      ClosureRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_complete_closure returned no row' }));
    return ok(ClosureRequest.rehydrate(toClosureProps(row.value)));
  }

  async cancel(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const p = request.props;
    const row = await one(
      this.supabase.rpc('org_cancel_closure', { p_org: p.organizationId, p_request_id: p.id }),
      ClosureRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_cancel_closure returned no row' }));
    return ok(ClosureRequest.rehydrate(toClosureProps(row.value)));
  }
}
