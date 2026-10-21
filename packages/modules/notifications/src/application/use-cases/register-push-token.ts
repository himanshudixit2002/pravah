import {
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type IdGenerator,
} from '@pravah/kernel';
import {
  toPushTokenDto,
  type PushTokenDto,
  type RegisterPushTokenInput,
} from '../../contracts/notifications';
import { type PushTokenRepository } from '../../domain/ports';
import { validatePushToken } from '../../domain/push-token';

export interface RegisterPushTokenDeps {
  readonly pushTokens: PushTokenRepository;
  readonly ids: IdGenerator;
}

/** Called after the app obtains (or refreshes) its Expo token. Re-registering the same token is a touch. */
export class RegisterPushTokenUseCase {
  constructor(private readonly deps: RegisterPushTokenDeps) {}

  async execute(input: RegisterPushTokenInput, ctx: ActorContext): AsyncResult<PushTokenDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const token = validatePushToken(input.token, input.platform);
    if (!token.ok) return token;
    const registered = await this.deps.pushTokens.register({
      id: this.deps.ids.next<'PushTokenId'>(),
      userId: actor.value,
      token: token.value,
      platform: input.platform,
      deviceId: input.deviceId ?? null,
      appVersion: input.appVersion ?? null,
      at: ctx.clock.now(),
    });
    if (!registered.ok) return registered;
    return ok(toPushTokenDto(registered.value));
  }
}
