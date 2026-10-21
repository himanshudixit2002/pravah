import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toPreferencesDto } from '../contracts/mappers';
import { type PreferencesDto } from '../contracts/profile';
import { type UserPreferencesRepository } from '../domain/ports';

/** Defaults apply when nothing was saved yet, so the apps never special-case an empty answer. */
export class GetPreferencesQuery {
  constructor(private readonly preferences: UserPreferencesRepository) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<PreferencesDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const preferences = await this.preferences.getPreferences(actor.value);
    if (!preferences.ok) return preferences;
    return ok(toPreferencesDto(preferences.value));
  }
}
