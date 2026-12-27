import { asId, err, ok, type ActorContext, type AsyncResult, type Money } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { type PaymentMethod } from '../domain/payment-record';
import { type CashCloseDto } from '../contracts/dtos';
import { CloseCashSessionInputSchema, type CloseCashSessionInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toCashCloseDto } from './dto';
import { moneyIn, orNull, parseInput, writeMeta } from './support';

/**
 * End-of-day cash close: the cashier enters what was counted per method; expected totals (float +
 * cash taken, card and UPI totals) are computed from the session's tenders inside the unit of
 * work, the variance is stored and `CashSessionClosed` is published.
 */
export class CloseCashSessionUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'cashSessions'>) {}

  async execute(input: CloseCashSessionInput, ctx: ActorContext): AsyncResult<CashCloseDto> {
    const orgId = requireMember(ctx, PERMISSIONS.pos);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CloseCashSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.cashSessions.findById(orgId.value, asId(parsed.value.sessionId));
    if (!found.ok) return found;
    if (found.value === null) return err(SalesErrors.CashSessionNotFound({ sessionId: parsed.value.sessionId }));
    const s = found.value.snapshot();
    const branch = requireBranch(ctx, s.branchId);
    if (!branch.ok) return branch;
    if (s.status !== 'open') return err(SalesErrors.CashSessionNotOpen({ sessionId: s.id }));
    const version = checkVersion(s.version, parsed.value.expectedVersion, 'cash session');
    if (!version.ok) return version;
    const counted = new Map<PaymentMethod, Money>();
    for (const row of parsed.value.counted) {
      const amount = moneyIn(row.amount, s.currency);
      if (!amount.ok) return amount;
      counted.set(row.method, (counted.get(row.method) ?? amount.value.subtract(amount.value)).add(amount.value));
    }
    const closed = await this.deps.cashSessions.close(
      {
        organizationId: orgId.value,
        sessionId: s.id,
        counted,
        notes: orNull(parsed.value.notes),
        expectedVersion: parsed.value.expectedVersion,
      },
      writeMeta(ctx),
    );
    return closed.ok ? ok(toCashCloseDto(closed.value)) : closed;
  }
}
