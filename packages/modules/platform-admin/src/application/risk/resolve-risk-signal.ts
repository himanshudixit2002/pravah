import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateBlocklistEntry, type NewBlocklistEntry } from '../../domain/blocklist';
import { PlatformAdminErrors } from '../../domain/errors';
import { planResolution } from '../../domain/risk-signal';
import {
  ResolveRiskSignalInputSchema,
  type ResolveRiskSignalInput,
  type RiskResolutionDto,
} from '../../contracts/risk';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBlocklistEntryDto, toRiskSignalDto } from '../dto';
import { eventIdOf, publishAll, stampEvents } from '../events';
import { parseInput } from '../validate';

/**
 * Triage outcome for one signal: `resolved` (nothing to do) or `blocked` with the blocklist entries
 * that stop the actor (phone, device, IP, ...). Signal, entries and audit commit together;
 * `RiskSignalResolved` lets the producing module react (for example reject a held claim).
 */
export class ResolveRiskSignalUseCase {
  constructor(
    private readonly deps: Pick<PlatformAdminDeps, 'riskSignals' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: ResolveRiskSignalInput, ctx: ActorContext): AsyncResult<RiskResolutionDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ResolveRiskSignalInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.riskSignals.findById(parsed.value.signalId);
    if (!found.ok) return found;
    if (found.value === null) {
      return err(PlatformAdminErrors.RiskSignalNotFound({ signalId: parsed.value.signalId }));
    }
    const now = ctx.clock.now();
    const requests = parsed.value.block.map((b) => ({
      kind: b.kind,
      value: b.value,
      expiresAt: b.expiresAt ? new Date(b.expiresAt) : null,
    }));
    const plan = planResolution(
      found.value,
      parsed.value.resolution,
      parsed.value.note,
      requests,
      admin.value,
      now,
    );
    if (!plan.ok) return plan;
    const entries: NewBlocklistEntry[] = [];
    for (const request of requests) {
      const entry = validateBlocklistEntry(
        { ...request, reason: parsed.value.note, riskSignalId: found.value.id },
        now,
      );
      if (!entry.ok) return entry;
      entries.push(entry.value);
    }
    const envelopes = stampEvents(
      [plan.value.event],
      ctx,
      this.deps.ids,
      found.value.organizationId,
    );
    const saved = await this.deps.riskSignals.resolve(
      plan.value.resolved,
      entries,
      writeMeta(ctx, admin.value, eventIdOf(envelopes, 'RiskSignalResolved')),
    );
    if (!saved.ok) return saved;
    await publishAll(this.deps.publisher, envelopes);
    return ok({
      signal: toRiskSignalDto(saved.value.signal),
      entries: saved.value.entries.map((e) => toBlocklistEntryDto(e, now)),
    });
  }
}
