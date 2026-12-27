import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  OptInWinnerPhotoInputSchema,
  type OptInWinnerPhotoInput,
  type WinnerDto,
} from '../contracts/winners';
import { type EngagementDeps } from './deps';
import { toWinnerDto } from './dto';
import { parseInput } from './validate';
import { ownWinner } from './winner-support';

/** The winner chooses whether the public wall shows their photo and testimonial (opt-in, revocable). */
export class OptInWinnerPhotoUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'winners' | 'customers'>) {}

  async execute(input: OptInWinnerPhotoInput, ctx: ActorContext): AsyncResult<WinnerDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(OptInWinnerPhotoInputSchema, input);
    if (!parsed.ok) return parsed;
    const winner = await ownWinner(this.deps, ctx, asId(parsed.value.winnerId));
    if (!winner.ok) return winner;
    const expected = winner.value.version;
    const photo = parsed.value.photoFileId ? asId<'FileId'>(parsed.value.photoFileId) : null;
    const set = winner.value.setPublicity(
      parsed.value.optIn,
      photo,
      parsed.value.testimonial ?? null,
    );
    if (!set.ok) return set;
    const saved = await this.deps.winners.setPublicity(winner.value, expected);
    if (!saved.ok) return saved;
    return ok(toWinnerDto(saved.value));
  }
}
