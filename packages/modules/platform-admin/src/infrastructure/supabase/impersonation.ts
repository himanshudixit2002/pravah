import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  type ImpersonatedAction,
  type ImpersonationGrant,
  type IssuedImpersonation,
  type StartImpersonationCommand,
} from '../../domain/impersonation';
import { type ImpersonationRef, type ImpersonationTokens } from '../../domain/ports';
import {
  asPlatformAdminClientLike,
  exactlyOne,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import { GrantRowSchema, IssuedGrantRowSchema, RecordedActionRowSchema, toGrant } from './rows';

/**
 * "View as" through the SQL functions. Starting and ending need the admin's session client
 * (the audit module refuses the service role there); validating and recording actions work with
 * the admin's client or the service role, which is what a server-side `buildActorContext` uses.
 * The token is generated and hashed in SQL; it leaves the database once, from `start`.
 */
export class SupabaseImpersonationTokens implements ImpersonationTokens {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async start(
    command: StartImpersonationCommand,
    ctx: ActorContext,
  ): AsyncResult<IssuedImpersonation> {
    const row = await exactlyOne(
      this.client.rpc('admin_start_impersonation', {
        p_organization_id: command.organizationId,
        p_target_user_id: command.targetUserId,
        p_consent_reference: command.consentReference,
        p_reason: command.reason,
        p_ip: command.ip,
        p_device: command.device,
        p_correlation_id: ctx.correlationId,
      }),
      IssuedGrantRowSchema,
      'admin_start_impersonation',
    );
    return row.ok ? ok({ token: row.value.token, grant: toGrant(row.value) }) : row;
  }

  async validate(token: string): AsyncResult<ImpersonationGrant> {
    const row = await exactlyOne(
      this.client.rpc('admin_validate_impersonation', { p_token: token }),
      GrantRowSchema,
      'admin_validate_impersonation',
    );
    return row.ok ? ok(toGrant(row.value)) : row;
  }

  async end(ref: ImpersonationRef, ctx: ActorContext): AsyncResult<ImpersonationGrant> {
    const row = await exactlyOne(
      this.client.rpc('admin_end_impersonation', {
        p_session_id: 'sessionId' in ref ? ref.sessionId : null,
        p_token: 'token' in ref ? ref.token : null,
        p_correlation_id: ctx.correlationId,
      }),
      GrantRowSchema,
      'admin_end_impersonation',
    );
    return row.ok ? ok(toGrant(row.value)) : row;
  }

  async recordAction(
    token: string,
    action: ImpersonatedAction,
    ctx: ActorContext,
  ): AsyncResult<{ readonly auditEntryId: string }> {
    const row = await exactlyOne(
      this.client.rpc('admin_record_impersonated_action', {
        p_token: token,
        p_action: action.action,
        p_subject_type: action.subjectType,
        p_subject_id: action.subjectId,
        p_details: action.details,
        p_correlation_id: ctx.correlationId,
      }),
      RecordedActionRowSchema,
      'admin_record_impersonated_action',
    );
    return row.ok ? ok({ auditEntryId: row.value.audit_entry_id }) : row;
  }
}
