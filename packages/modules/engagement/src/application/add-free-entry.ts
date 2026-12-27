import { asId, err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  AddFreeEntryInputSchema,
  type AddFreeEntryInput,
  type MyEntryDto,
} from '../contracts/draws';
import { eligibilityProblem } from '../domain/draw/compliance';
import { EngagementErrors } from '../domain/errors';
import { ownCustomer } from './access';
import { type EngagementDeps } from './deps';
import { parseInput } from './validate';

/**
 * The no-purchase-necessary route (SPEC: Compliance): a linked customer enters a draw through the free
 * entry form, behind a CAPTCHA, once per draw. Creates an entry with source `free_entry` and weight 1.
 * Runs on the server (the SQL write is service-role only, so the CAPTCHA cannot be skipped).
 */
export class AddFreeEntryUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'readModel' | 'entries' | 'captcha' | 'customers' | 'ids'
    >,
  ) {}

  async execute(input: AddFreeEntryInput, ctx: ActorContext): AsyncResult<MyEntryDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(AddFreeEntryInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const draw = await this.deps.readModel.drawPublic(asId(p.drawId));
    if (!draw.ok) return draw;
    if (draw.value?.organizationId !== p.organizationId) {
      return err(EngagementErrors.DrawNotFound({ drawId: p.drawId }));
    }
    const view = draw.value;
    if (!view.compliance.freeEntryEnabled) return err(EngagementErrors.FreeEntryDisabled());
    const now = ctx.clock.now();
    if (view.status !== 'scheduled' || now.getTime() >= view.entriesCloseAt.getTime()) {
      return err(EngagementErrors.DrawEntriesClosed({ drawId: view.id }));
    }
    const declaration = { ageConfirmed: p.ageConfirmed, regionCode: p.regionCode ?? null };
    const problem = eligibilityProblem(view.compliance, declaration);
    if (problem === 'region') {
      return err(EngagementErrors.IneligibleRegion({ regions: view.compliance.eligibleRegions }));
    }
    if (problem === 'age') {
      return err(EngagementErrors.IneligibleAge({ minimumAge: view.compliance.minimumAge }));
    }
    const human = await this.deps.captcha.verify(p.captchaToken, p.remoteIp ?? null);
    if (!human.ok) return human;
    if (!human.value) return err(EngagementErrors.CaptchaFailed());
    const customer = await ownCustomer(this.deps, ctx, view.organizationId);
    if (!customer.ok) return customer;
    const entry = await this.deps.entries.addFreeEntry({
      id: this.deps.ids.next<'DrawEntryId'>(),
      organizationId: view.organizationId,
      campaignId: view.campaignId,
      drawId: view.id,
      customerId: customer.value,
      userId: user.value,
      declaration,
      now,
    });
    if (!entry.ok) return entry;
    const e = entry.value;
    return ok({
      entryId: e.id,
      organizationId: e.organizationId,
      organizationName: view.organizationName,
      campaignId: e.campaignId,
      drawId: e.drawId,
      drawName: view.name,
      drawStatus: view.status,
      scheduledAt: view.scheduledAt.toISOString(),
      source: e.source,
      weight: e.weight,
      status: e.status,
      ineligibleReason: e.ineligibleReason,
      createdAt: e.createdAt.toISOString(),
    });
  }
}
