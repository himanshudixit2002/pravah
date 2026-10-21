import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toPreferencesDto } from '../contracts/mappers';
import {
  UpdatePreferencesInputSchema,
  type PreferencesDto,
  type UpdatePreferencesInput,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { type UserPreferencesRepository } from '../domain/ports';
import { applyPreferencesPatch } from '../domain/preferences';

/** Locale (en-IN / hi-IN), timezone, theme and reduced motion. Partial updates merge over the current values. */
export class UpdatePreferencesUseCase {
  constructor(private readonly preferences: UserPreferencesRepository) {}

  async execute(input: UpdatePreferencesInput, ctx: ActorContext): AsyncResult<PreferencesDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(UpdatePreferencesInputSchema, input);
    if (!parsed.ok) return parsed;
    const current = await this.preferences.getPreferences(actor.value);
    if (!current.ok) return current;
    const next = applyPreferencesPatch(current.value, parsed.value);
    if (!next.ok) return next;
    const saved = await this.preferences.savePreferences(actor.value, next.value);
    if (!saved.ok) return saved;
    return ok(toPreferencesDto(saved.value));
  }
}
