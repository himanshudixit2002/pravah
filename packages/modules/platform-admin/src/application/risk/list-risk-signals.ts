import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListRiskSignalsInputSchema,
  type ListRiskSignalsInput,
  type RiskSignalPageDto,
} from '../../contracts/risk';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toRiskSignalDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Fraud and risk triage: flagged claims, suspicious redemptions, referral abuse, odd logins. */
export class ListRiskSignalsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'riskSignals'>) {}

  async execute(input: ListRiskSignalsInput, ctx: ActorContext): AsyncResult<RiskSignalPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListRiskSignalsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.riskSignals.list(
      {
        status: parsed.value.status,
        kind: parsed.value.kind,
        minScore: parsed.value.minScore,
        organizationId:
          parsed.value.organizationId === undefined
            ? undefined
            : asId<'OrganizationId'>(parsed.value.organizationId),
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toRiskSignalDto));
  }
}
