import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type PushTokenRepository, type RegisterTokenCommand } from '../../domain/ports';
import { type PushToken } from '../../domain/push-token';

export class InMemoryPushTokenRepository implements PushTokenRepository {
  /** Keyed by the token string, which is unique across users. */
  readonly tokens = new Map<string, PushToken>();

  register(command: RegisterTokenCommand): AsyncResult<PushToken> {
    const existing = this.tokens.get(command.token);
    const token: PushToken = existing
      ? {
          ...existing,
          // Ownership moves with the login: a shared phone now belongs to the current user.
          userId: command.userId,
          platform: command.platform,
          deviceId: command.deviceId,
          appVersion: command.appVersion,
          lastSeenAt: command.at,
          invalidatedAt: null,
        }
      : {
          id: command.id,
          userId: command.userId,
          token: command.token,
          platform: command.platform,
          deviceId: command.deviceId,
          appVersion: command.appVersion,
          lastSeenAt: command.at,
          invalidatedAt: null,
          createdAt: command.at,
        };
    this.tokens.set(token.token, token);
    return Promise.resolve(ok(token));
  }

  unregister(userId: UserId, token: string, at: Date): AsyncResult<boolean> {
    const existing = this.tokens.get(token);
    if (existing?.userId !== userId || existing.invalidatedAt !== null) {
      return Promise.resolve(ok(false));
    }
    this.tokens.set(token, { ...existing, invalidatedAt: at });
    return Promise.resolve(ok(true));
  }

  findActiveByUsers(userIds: readonly UserId[]): AsyncResult<readonly PushToken[]> {
    const wanted = new Set(userIds);
    return Promise.resolve(
      ok([...this.tokens.values()].filter((t) => wanted.has(t.userId) && t.invalidatedAt === null)),
    );
  }

  invalidate(tokens: readonly string[], at: Date): AsyncResult<number> {
    let count = 0;
    for (const token of tokens) {
      const existing = this.tokens.get(token);
      if (existing?.invalidatedAt !== null) continue;
      this.tokens.set(token, { ...existing, invalidatedAt: at });
      count += 1;
    }
    return Promise.resolve(ok(count));
  }
}
