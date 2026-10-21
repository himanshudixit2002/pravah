import {
  CommonErrors,
  asId,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type Result,
} from '@pravah/kernel';
import { toProfileDto } from '../contracts/mappers';
import {
  UpdateProfileInputSchema,
  type ProfileDto,
  type UpdateProfileInput,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { IdentityErrors } from '../domain/errors';
import { type UserProfileRepository } from '../domain/ports';
import { type FileId } from '../domain/types';
import { type UserProfile } from '../domain/user-profile';

const CONSENT_SOURCE = 'profile_settings';

/** Display name, avatar and marketing consent, guarded by the version the form loaded. */
export class UpdateProfileUseCase {
  constructor(private readonly profiles: UserProfileRepository) {}

  async execute(input: UpdateProfileInput, ctx: ActorContext): AsyncResult<ProfileDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(UpdateProfileInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.profiles.findById(actor.value);
    if (!found.ok) return found;
    if (found.value === null) return err(IdentityErrors.ProfileNotFound({ userId: actor.value }));
    if (found.value.props.version !== parsed.value.expectedVersion) {
      return err(
        CommonErrors.Conflict({
          expected: parsed.value.expectedVersion,
          actual: found.value.props.version,
        }),
      );
    }
    const updated = this.apply(found.value, parsed.value, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.profiles.save(updated.value);
    if (!saved.ok) return saved;
    return ok(toProfileDto(saved.value));
  }

  private apply(profile: UserProfile, input: UpdateProfileInput, now: Date): Result<UserProfile> {
    let current: Result<UserProfile> = ok(profile);
    if (input.displayName !== undefined && current.ok) {
      current = current.value.rename(input.displayName, now);
    }
    if (input.avatarFileId !== undefined && current.ok) {
      const fileId =
        input.avatarFileId === null ? null : (asId<'FileId'>(input.avatarFileId) as FileId);
      current = current.value.setAvatar(fileId, now);
    }
    if (input.marketingConsent !== undefined && current.ok) {
      current = current.value.setMarketingConsent(input.marketingConsent, now, CONSENT_SOURCE);
    }
    return current;
  }
}
