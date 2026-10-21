import { ok, type ActorContext, type AsyncResult, type UserId } from '@pravah/kernel';
import { SignOutInputSchema, type SignOutInput } from '../../contracts/auth';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway, type SessionRegistry } from '../../domain/ports';

/**
 * Signs out at the provider and keeps the device list honest: `local` revokes this device's row,
 * `others` every other row, `global` all of them. Registry failures are logged, not surfaced:
 * the user is signed out either way.
 */
export class SignOutUseCase {
  constructor(
    private readonly auth: AuthGateway,
    private readonly sessions: SessionRegistry,
  ) {}

  async execute(input: SignOutInput, ctx: ActorContext): AsyncResult<void> {
    const parsed = validateInput(SignOutInputSchema, input);
    if (!parsed.ok) return parsed;
    const signedOut = await this.auth.signOut(parsed.value.scope);
    if (!signedOut.ok) return signedOut;
    if (ctx.actorId !== null) {
      await this.syncRegistry(ctx.actorId, parsed.value.scope, parsed.value.supabaseSessionId, ctx);
    }
    return ok();
  }

  private async syncRegistry(
    userId: UserId,
    scope: 'local' | 'others' | 'global',
    supabaseSessionId: string | null,
    ctx: ActorContext,
  ): Promise<void> {
    if (scope === 'local') {
      if (supabaseSessionId === null) return;
      const current = await this.sessions.findBySupabaseSessionId(userId, supabaseSessionId);
      if (!current.ok || !current.value?.isActive) return;
      const revoked = await this.sessions.revoke(current.value.id, userId);
      if (!revoked.ok)
        ctx.logger.warn('session row not revoked on sign-out', { code: revoked.error.code });
      return;
    }
    const keep = scope === 'others' ? supabaseSessionId : null;
    const revoked = await this.sessions.revokeOthers(userId, keep);
    if (!revoked.ok)
      ctx.logger.warn('session rows not revoked on sign-out', { code: revoked.error.code });
  }
}
