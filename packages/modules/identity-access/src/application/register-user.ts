import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toProfileDto } from '../contracts/mappers';
import {
  RegisterUserInputSchema,
  type RegisterUserInput,
  type RegisterUserOutput,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { type UserProfileRepository } from '../domain/ports';
import { DEFAULT_PREFERENCES, applyPreferencesPatch } from '../domain/preferences';
import { defaultDisplayName, validateDisplayName } from '../domain/user-profile';

/**
 * Runs right after the first successful Supabase sign-in. The auth trigger already inserted a bare
 * profile row; this completes it (name, preferences, method) and emits `UserRegistered` once.
 * Safe to call on every sign-in: later calls return the existing profile without an event.
 */
export class RegisterUserUseCase {
  constructor(private readonly profiles: UserProfileRepository) {}

  async execute(input: RegisterUserInput, ctx: ActorContext): AsyncResult<RegisterUserOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(RegisterUserInputSchema, input);
    if (!parsed.ok) return parsed;
    const email = parsed.value.email ?? null;
    const phone = parsed.value.phone ?? null;
    const preferences = applyPreferencesPatch(DEFAULT_PREFERENCES, {
      ...(parsed.value.locale === undefined ? {} : { locale: parsed.value.locale }),
      ...(parsed.value.timezone === undefined ? {} : { timezone: parsed.value.timezone }),
    });
    if (!preferences.ok) return preferences;
    const displayName = validateDisplayName(
      parsed.value.displayName ?? defaultDisplayName(email, phone),
    );
    if (!displayName.ok) return displayName;

    const outcome = await this.profiles.register({
      userId: actor.value,
      displayName: displayName.value,
      method: parsed.value.method,
      email,
      phone,
      preferences: preferences.value,
    });
    if (!outcome.ok) return outcome;
    ctx.logger.info('user registered', {
      userId: actor.value,
      method: parsed.value.method,
      created: outcome.value.created,
    });
    return ok({ profile: toProfileDto(outcome.value.profile), created: outcome.value.created });
  }
}
