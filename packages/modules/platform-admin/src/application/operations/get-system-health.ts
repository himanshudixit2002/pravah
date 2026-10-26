import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  DEFAULT_HEALTH_THRESHOLDS,
  assessSystemHealth,
  type HealthThresholds,
} from '../../domain/system-health';
import { type SystemHealthDto } from '../../contracts/operations';
import { requireAdminOrService } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toSystemHealthDto } from '../dto';

/**
 * Queue depth (pgmq), outbox backlog and failures, cron runs and scheduled-job runs, graded into
 * traffic lights. Platform admins and the service role (an uptime monitor) may read it.
 */
export class GetSystemHealthQuery {
  constructor(
    private readonly deps: Pick<PlatformAdminDeps, 'health'>,
    private readonly thresholds: HealthThresholds = DEFAULT_HEALTH_THRESHOLDS,
  ) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<SystemHealthDto> {
    const allowed = requireAdminOrService(ctx);
    if (!allowed.ok) return allowed;
    const snapshot = await this.deps.health.snapshot();
    if (!snapshot.ok) return snapshot;
    return ok(toSystemHealthDto(assessSystemHealth(snapshot.value, this.thresholds)));
  }
}
