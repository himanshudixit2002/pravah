import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrganizationSummaryDto } from '../../contracts/dtos';
import { type OrganizationsDeps } from '../deps';
import { toSummaryDto } from '../dto';

/** The organization switcher: every organization the user is an active member of. */
export class ListMyOrganizationsQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'organizations'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly OrganizationSummaryDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const list = await this.deps.organizations.listForUser(actor.value);
    return list.ok ? ok(list.value.map(toSummaryDto)) : list;
  }
}
