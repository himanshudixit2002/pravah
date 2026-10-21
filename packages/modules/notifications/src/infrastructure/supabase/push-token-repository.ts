import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type PushTokenRepository, type RegisterTokenCommand } from '../../domain/ports';
import { type PushToken } from '../../domain/push-token';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { PushTokenRowSchema, parseRow, parseRows, toPushToken } from './rows';

const TOKEN_COLUMNS =
  'id, user_id, token, platform, device_id, app_version, last_seen_at, invalidated_at, created_at';

/** Registration runs as the signed-in user through a SQL function (it may move the token between users). */
export class SupabasePushTokenRepository implements PushTokenRepository {
  constructor(private readonly db: SupabaseLike) {}

  async register(command: RegisterTokenCommand): AsyncResult<PushToken> {
    const { data, error } = await this.db.rpc(FUNCTIONS.registerPushToken, {
      p_id: command.id,
      p_token: command.token,
      p_platform: command.platform,
      p_device_id: command.deviceId,
      p_app_version: command.appVersion,
    });
    if (error) return failed(error);
    const row = parseRow(PushTokenRowSchema, data);
    return row.ok ? ok(toPushToken(row.value)) : row;
  }

  async unregister(_userId: UserId, token: string, _at: Date): AsyncResult<boolean> {
    const { data, error } = await this.db.rpc(FUNCTIONS.unregisterPushToken, { p_token: token });
    if (error) return failed(error);
    return ok(data === true);
  }

  async findActiveByUsers(userIds: readonly UserId[]): AsyncResult<readonly PushToken[]> {
    if (userIds.length === 0) return ok([]);
    const { data, error } = await this.db
      .from(TABLES.pushTokens)
      .select(TOKEN_COLUMNS)
      .in('user_id', userIds)
      .is('invalidated_at', null);
    if (error) return failed(error);
    const rows = parseRows(PushTokenRowSchema, data);
    return rows.ok ? ok(rows.value.map(toPushToken)) : rows;
  }

  async invalidate(tokens: readonly string[], at: Date): AsyncResult<number> {
    if (tokens.length === 0) return ok(0);
    const { data, error } = await this.db
      .from(TABLES.pushTokens)
      .update({ invalidated_at: at.toISOString() })
      .in('token', tokens)
      .is('invalidated_at', null)
      .select('id');
    if (error) return failed(error);
    return ok(Array.isArray(data) ? data.length : 0);
  }
}
