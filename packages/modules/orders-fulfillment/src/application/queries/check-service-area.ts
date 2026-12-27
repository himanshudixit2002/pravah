import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CheckServiceAreaInputSchema,
  type CheckServiceAreaInput,
  type ServiceAreaDto,
} from '../../contracts/queries';
import { type OrdersFulfillmentDeps } from '../deps';
import { parseInput } from '../validate';

/** "Do you deliver to 400001?" before the customer fills the cart. */
export class CheckServiceAreaQuery {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'serviceAreas'>) {}

  async execute(input: CheckServiceAreaInput, ctx: ActorContext): AsyncResult<ServiceAreaDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(CheckServiceAreaInputSchema, input);
    if (!parsed.ok) return parsed;
    const verdict = await this.deps.serviceAreas.check(
      asId<'OrganizationId'>(parsed.value.organizationId),
      {
        pincode: parsed.value.pincode,
        city: parsed.value.city,
        latitude: parsed.value.latitude,
        longitude: parsed.value.longitude,
      },
    );
    if (!verdict.ok) return verdict;
    return ok(
      verdict.value.served
        ? { served: true, matchedBy: verdict.value.matchedBy, reason: null }
        : { served: false, matchedBy: null, reason: verdict.value.reason },
    );
  }
}
