import { CommonErrors, err, ok, type AsyncResult, type Result, type UserId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type RegisterProfileInput,
  type RegisterProfileOutcome,
  type UserPreferencesRepository,
  type UserProfileRepository,
} from '../../domain/ports';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../domain/preferences';
import { type UserProfile } from '../../domain/user-profile';
import {
  asClientLike,
  type IdentityClient,
  type PostgrestResponse,
  type SupabaseClientLike,
} from './client';
import { mapPostgrestError } from './errors';
import {
  UserProfileRowSchema,
  parseRow,
  parseRows,
  preferencesToColumns,
  profileFromRow,
  profileToEditableColumns,
} from './rows';

const TABLE = 'user_profiles';
const RegisterResultSchema = z.object({ profile: UserProfileRowSchema, created: z.boolean() });

/**
 * Reads go through PostgREST under RLS (a user sees only their own row); lifecycle writes go
 * through the `identity_*` SQL functions so state checks and events stay transactional.
 */
export class SupabaseUserProfileRepository
  implements UserProfileRepository, UserPreferencesRepository
{
  private readonly client: SupabaseClientLike;

  constructor(client: IdentityClient) {
    this.client = asClientLike(client);
  }

  async findById(userId: UserId): AsyncResult<UserProfile | null> {
    const response = await this.client.from(TABLE).select('*').eq('id', userId).maybeSingle();
    return this.optionalProfile(response);
  }

  async register(input: RegisterProfileInput): AsyncResult<RegisterProfileOutcome> {
    const response = await this.client.rpc('identity_register_user', {
      p_display_name: input.displayName,
      p_method: input.method,
      p_locale: input.preferences.locale,
      p_timezone: input.preferences.timezone,
      p_email: input.email,
      p_phone: input.phone,
    });
    if (response.error) return err(mapPostgrestError(response.error));
    const parsed = parseRow(RegisterResultSchema, response.data, 'identity_register_user');
    if (!parsed.ok) return parsed;
    return ok({ profile: profileFromRow(parsed.value.profile), created: parsed.value.created });
  }

  async save(profile: UserProfile): AsyncResult<UserProfile> {
    const response = await this.client
      .from(TABLE)
      .update(profileToEditableColumns(profile))
      .eq('id', profile.id)
      .eq('version', profile.props.version)
      .select('*')
      .maybeSingle();
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null) {
      // Either the version moved on or RLS hid the row; both read as "reload and retry".
      return err(CommonErrors.Conflict({ expected: profile.props.version }));
    }
    return this.profile(response.data);
  }

  async scheduleDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    return this.lifecycle('identity_request_deletion', { p_source: lastConsentSource(profile) });
  }

  async cancelDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    return this.lifecycle('identity_cancel_deletion', { p_source: lastConsentSource(profile) });
  }

  async listDueForDeletion(now: Date, limit: number): AsyncResult<readonly UserProfile[]> {
    const response = await this.client.rpc('identity_due_deletions', {
      p_before: now.toISOString(),
      p_limit: limit,
    });
    if (response.error) return err(mapPostgrestError(response.error));
    const rows = parseRows(UserProfileRowSchema, response.data ?? [], TABLE);
    return rows.ok ? ok(rows.value.map(profileFromRow)) : rows;
  }

  async finalizeDeletion(profile: UserProfile): AsyncResult<UserProfile> {
    return this.lifecycle('identity_finalize_deletion', { p_user_id: profile.id });
  }

  async getPreferences(userId: UserId): AsyncResult<UserPreferences> {
    const profile = await this.findById(userId);
    if (!profile.ok) return profile;
    return ok(profile.value?.props.preferences ?? DEFAULT_PREFERENCES);
  }

  async savePreferences(
    userId: UserId,
    preferences: UserPreferences,
  ): AsyncResult<UserPreferences> {
    const response = await this.client
      .from(TABLE)
      .update(preferencesToColumns(preferences))
      .eq('id', userId)
      .select('*')
      .maybeSingle();
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null) return err(CommonErrors.NotFound({ userId }));
    const profile = this.profile(response.data);
    return profile.ok ? ok(profile.value.props.preferences) : profile;
  }

  private async lifecycle(fn: string, args: Record<string, unknown>): AsyncResult<UserProfile> {
    const response = await this.client.rpc(fn, args);
    if (response.error) return err(mapPostgrestError(response.error));
    return this.profile(response.data);
  }

  private profile(raw: unknown): Result<UserProfile> {
    const row = parseRow(UserProfileRowSchema, raw, TABLE);
    return row.ok ? ok(profileFromRow(row.value)) : row;
  }

  private optionalProfile(response: PostgrestResponse): Result<UserProfile | null> {
    if (response.error) return err(mapPostgrestError(response.error));
    if (response.data === null || response.data === undefined) return ok(null);
    return this.profile(response.data);
  }
}

/** The use case appended the consent entry before calling; the SQL function records the same source. */
function lastConsentSource(profile: UserProfile): string {
  const last = profile.props.consentLog[profile.props.consentLog.length - 1];
  return last?.source ?? 'account_settings';
}
