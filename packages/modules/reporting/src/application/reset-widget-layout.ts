import {
  ok,
  requireActor,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type WidgetLayoutDto } from '../contracts/layouts';
import { defaultDashboardLayout } from '../domain/widget-layout';
import { type ReportingDeps } from './deps';
import { toLayoutDto } from './dto';

/** Drops the member's saved arrangement; the dashboard shows the default layout again. */
export class ResetWidgetLayoutUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'layouts'>) {}

  async execute(ctx: ActorContext): AsyncResult<WidgetLayoutDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const removed = await this.deps.layouts.remove(user.value, org.value);
    return removed.ok ? ok(toLayoutDto(defaultDashboardLayout(user.value, org.value))) : removed;
  }
}
