import { err, ok, type AsyncResult, type Result, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type RecordLoginInput,
  type RecordLoginOutcome,
  type SessionRegistry,
} from '../../domain/ports';
import { type SessionId } from '../../domain/types';
import { type UserSession } from '../../domain/user-session';
import {
  asClientLike,
  type IdentityClient,
  type PostgrestResponse,
  type SupabaseClientLike,
} from './client';
import { mapPostgrestError } from './errors';
import { UserSessionRowSchema, parseRow, parseRows, sessionFromRow } from './rows';

const TABLE = 'user_sessions';
const RecordLoginResultSchema = z.object({
  sessionId: z.uuid(),
  isNewDevice: z.boolean(),
  session: UserSessionRowSchema,
});

/** `SessionRegistry` over `user_sessions` and the `identity_*` session functions. */
export class SupabaseSessionRegistry implements SessionRegistry {
  private readonly client: SupabaseClientLike;

  constructor(client: IdentityClient) {
    this.client = asClientLike(client);
  }

  async recordLogin(input: RecordLoginInput): AsyncResult<RecordLoginOutcome> {
    const response = await this.client.rpc('identity_record_login', {
      p_supabase_session_id: input.supabaseSessionId,
      p_device_label: input.deviceLabel,
      p_platform: input.platform,
      p_user_agent: input.userAgent,
      p_ip: input.ipAddress,
    });
    if (response.error) return err(mapPostgrestError(response.error));
    const parsed = parseRow(RecordLoginResultSchema, response.data, 'identity_record_login');
    if (!parsed.ok) return parsed;
    return ok({
      session: sessionFromRow(parsed.value.session),
      isNewDevice: parsed.value.isNewDevice,
    });
  }

  async findById(sessionId: SessionId, userId: UserId): AsyncResult<UserSession | null> {
    const response = await this.client
      .from(TABLE)
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();
    return this.optional(response);
  }

  async findBySupabaseSessionId(
    userId: UserId,
    supabaseSessionId: string,
  ): AsyncResult<UserSession | null> {
    const response = await this.client
      .from(TABLE)
      .select('*')
      .eq('user_id', userId)
      .eq('supabase_session_id', supabaseSessionId)
      .maybeSingle();
    return this.optional(response);
  }

  async listForUser(
    userId: UserId,
    options: { readonly includeRevoked: boolean },
  ): AsyncResult<readonly UserSession[]> {
    let query = this.client.from(TABLE).select('*').eq('user_id', userId);
    if (!options.includeRevoked) query = query.is('revoked_at', null);
    const response = await query.order('last_seen_at', { ascending: false });
    if (response.error) return err(mapPostgrestError(response.error));
    const rows = parseRows(UserSessionRowSchema, response.data ?? [], TABLE);
    return rows.ok ? ok(rows.value.map(sessionFromRow)) : rows;
  }

  async revoke(sessionId: SessionId, _userId: UserId): AsyncResult<UserSession> {
    const response = await this.client.rpc('identity_revoke_session', { p_session_id: sessionId });
    if (response.error) return err(mapPostgrestError(response.error));
    return this.session(response.data);
  }

  async revokeOthers(_userId: UserId, keepSupabaseSessionId: string | null): AsyncResult<number> {
    const response = await this.client.rpc('identity_revoke_other_sessions', {
      p_keep_supabase_session_id: keepSupabaseSessionId,
    });
    if (response.error) return err(mapPostgrestError(response.error));
    const count = z.number().int().safeParse(response.data);
    return count.success ? ok(count.data) : ok(0);
  }

  private session(raw: unknown): Result<UserSession> {
    const row = parseRow(UserSessionRowSchema, raw, TABLE);
    return row.ok ? ok(sessionFromRow(row.value)) : row;
  }

  private optional(response: PostgrestResponse): Result<UserSession | null> {
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null || response.data === undefined) return ok(null);
    return this.session(response.data);
  }
}
