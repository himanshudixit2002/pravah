import { asId, ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CashSession } from '../domain/cash-session';
import { type CashCloseDto } from '../contracts/dtos';
import { OpenCashSessionInputSchema, type OpenCashSessionInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toCashCloseDto } from './dto';
import { moneyIn, orNull, parseInput, writeMeta } from './support';

/** Opens a branch's till with its opening float; one open session per branch. */
export class OpenCashSessionUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'cashSessions' | 'settings' | 'entitlements' | 'ids'>) {}

  async execute(input: OpenCashSessionInput, ctx: ActorContext): AsyncResult<CashCloseDto> {
    const orgId = requireMember(ctx, PERMISSIONS.pos);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(OpenCashSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId);
    if (!branch.ok) return branch;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'pos');
    if (!feature.ok) return feature;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const float = moneyIn(parsed.value.openingFloat, settings.value.currency);
    if (!float.ok) return float;
    const session = CashSession.open({
      id: asId<'CashSessionId'>(parsed.value.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      branchId: asId<'BranchId'>(parsed.value.branchId),
      openingFloat: float.value,
      openedBy: ctx.actorId,
      now: ctx.clock.now(),
      notes: orNull(parsed.value.notes),
    });
    if (!session.ok) return session;
    const opened = await this.deps.cashSessions.open(session.value, writeMeta(ctx));
    return opened.ok ? ok(toCashCloseDto(opened.value)) : opened;
  }
}
