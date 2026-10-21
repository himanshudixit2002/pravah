import {
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type Result,
  type UserId,
} from '@pravah/kernel';
import {
  fromPreferenceDto,
  toPreferenceDto,
  type PreferencesDto,
  type UpdatePreferencesInput,
} from '../../contracts/notifications';
import { NOTIFICATION_CATEGORIES } from '../../domain/categories';
import { type PreferenceRepository } from '../../domain/ports';
import {
  defaultPreference,
  validatePreference,
  type NotificationPreference,
} from '../../domain/preferences';
import { NotificationErrors } from '../../domain/errors';

export interface PreferencesDeps {
  readonly preferences: PreferenceRepository;
}

async function loadPreferences(
  repo: PreferenceRepository,
  userId: UserId,
): AsyncResult<PreferencesDto> {
  const stored = await repo.findByUser(userId);
  if (!stored.ok) return stored;
  const byCategory = new Map(stored.value.map((p) => [p.category, p]));
  // Every category is always present so the settings screen never has to invent defaults.
  const preferences = NOTIFICATION_CATEGORIES.map((category) =>
    toPreferenceDto(byCategory.get(category) ?? defaultPreference(userId, category)),
  );
  return ok({ userId, preferences });
}

export class GetPreferencesQuery {
  constructor(private readonly deps: PreferencesDeps) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<PreferencesDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    return loadPreferences(this.deps.preferences, actor.value);
  }
}

/** Replaces the given categories' settings; untouched categories keep their current values. */
export class UpdatePreferencesUseCase {
  constructor(private readonly deps: PreferencesDeps) {}

  async execute(input: UpdatePreferencesInput, ctx: ActorContext): AsyncResult<PreferencesDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const validated = validateAll(
      input.preferences.map((dto) => fromPreferenceDto(actor.value, dto)),
    );
    if (!validated.ok) return validated;
    const saved = await this.deps.preferences.upsert(validated.value);
    if (!saved.ok) return saved;
    return loadPreferences(this.deps.preferences, actor.value);
  }
}

function validateAll(
  preferences: readonly NotificationPreference[],
): Result<NotificationPreference[]> {
  const seen = new Set<string>();
  const out: NotificationPreference[] = [];
  for (const preference of preferences) {
    if (seen.has(preference.category)) {
      return err(
        NotificationErrors.InvalidPreference(
          { category: preference.category },
          'A category appears more than once',
        ),
      );
    }
    seen.add(preference.category);
    const valid = validatePreference(preference);
    if (!valid.ok) return valid;
    out.push(valid.value);
  }
  return ok(out);
}
