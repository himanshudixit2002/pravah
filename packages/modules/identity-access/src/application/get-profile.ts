import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toProfileDto } from '../contracts/mappers';
import {
  IsPlatformAdminInputSchema,
  type IsPlatformAdminInput,
  type ProfileDto,
} from '../contracts/profile';
import { validateInput } from '../contracts/validate';
import { IdentityErrors } from '../domain/errors';
import { type UserProfileRepository } from '../domain/ports';
import { requireSelfOrPlatformAdmin } from './access';

/** The caller's own profile, or any profile for a platform admin. */
export class GetProfileQuery {
  constructor(private readonly profiles: UserProfileRepository) {}

  async execute(input: IsPlatformAdminInput, ctx: ActorContext): AsyncResult<ProfileDto> {
    const parsed = validateInput(IsPlatformAdminInputSchema, input);
    if (!parsed.ok) return parsed;
    const target = requireSelfOrPlatformAdmin(
      ctx,
      parsed.value.userId === undefined ? undefined : asId<'UserId'>(parsed.value.userId),
    );
    if (!target.ok) return target;
    const profile = await this.profiles.findById(target.value);
    if (!profile.ok) return profile;
    if (profile.value === null)
      return err(IdentityErrors.ProfileNotFound({ userId: target.value }));
    return ok(toProfileDto(profile.value));
  }
}
