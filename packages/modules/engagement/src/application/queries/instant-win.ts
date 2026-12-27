import {
  asId,
  err,
  ok,
  requireActor,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { z } from 'zod';
import {
  type InstantWinConfigDto,
  PlayIdInputSchema,
  type PlayIdInput,
  type PlayRevealDto,
} from '../../contracts/instant-win';
import { EngagementErrors } from '../../domain/errors';
import { ownCustomer } from '../access';
import { type EngagementDeps } from '../deps';
import { toInstantWinConfigDto, toPlayRevealDto } from '../dto';
import { parseInput } from '../validate';

/** Replays the outcome of a played play (the customer re-opens the card): nothing is decided here. */
export class GetPlayRevealQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'instantWin' | 'customers'>) {}

  async execute(input: PlayIdInput, ctx: ActorContext): AsyncResult<PlayRevealDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PlayIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const play = await this.deps.instantWin.findPlay(asId(parsed.value.playId));
    if (!play.ok) return play;
    const notFound = err(EngagementErrors.InstantWinPlayNotFound({ playId: parsed.value.playId }));
    if (play.value === null) return notFound;
    const customer = await ownCustomer(this.deps, ctx, play.value.organizationId);
    if (!customer.ok || customer.value !== play.value.customerId) return notFound;
    const reveal = play.value.reveal();
    if (reveal === null)
      return err(
        EngagementErrors.InstantWinPlayNotFound({ playId: play.value.id, status: 'pending' }),
      );
    return ok(toPlayRevealDto(reveal, null));
  }
}

const CampaignInputSchema = z.object({ campaignId: z.uuid() });

/** A campaign's instant-win configuration for the dashboard (any member). */
export class GetInstantWinConfigQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'instantWin'>) {}

  async execute(
    input: { readonly campaignId: string },
    ctx: ActorContext,
  ): AsyncResult<InstantWinConfigDto> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CampaignInputSchema, input);
    if (!parsed.ok) return parsed;
    const config = await this.deps.instantWin.findConfig(
      orgId.value,
      asId(parsed.value.campaignId),
    );
    if (!config.ok) return config;
    if (config.value === null)
      return err(EngagementErrors.InstantWinNotConfigured({ campaignId: parsed.value.campaignId }));
    return ok(toInstantWinConfigDto(config.value));
  }
}
