import {
  ok,
  requireActor,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type WidgetLayoutDto } from '../../contracts/layouts';
import { defaultDashboardLayout } from '../../domain/widget-layout';
import { type ReportingDeps } from '../deps';
import { toLayoutDto } from '../dto';

/** The signed-in member's dashboard arrangement, or the default one until they save their own. */
export class GetWidgetLayoutQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'layouts'>) {}

  async execute(ctx: ActorContext): AsyncResult<WidgetLayoutDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const found = await this.deps.layouts.find(user.value, org.value);
    if (!found.ok) return found;
    return ok(toLayoutDto(found.value ?? defaultDashboardLayout(user.value, org.value)));
  }
}
