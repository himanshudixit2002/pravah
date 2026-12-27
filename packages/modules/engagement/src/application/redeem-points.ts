import {
  CommonErrors,
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import {
  RedeemPointsInputSchema,
  type RedeemPointsInput,
  type RedeemResultDto,
} from '../contracts/loyalty';
import { EngagementErrors } from '../domain/errors';
import { memberOrSelf, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toLedgerEntryDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/**
 * Spends points at the counter (`voucher.redeem`) or at checkout (the customer): the account row is
 * locked, the oldest-expiring lots are used first, and the value at the program's rate is returned for
 * the bill. Retries with the same idempotency key return the first result. Emits `PointsRedeemed`.
 */
export class RedeemPointsUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'programs' | 'accounts' | 'customers' | 'accountingValue' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(input: RedeemPointsInput, ctx: ActorContext): AsyncResult<RedeemResultDto> {
    const parsed = parseInput(RedeemPointsInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const organizationId = (p.organizationId ?? ctx.organizationId) as OrganizationId | null;
    if (organizationId === null) {
      return err(CommonErrors.ValidationFailed({ field: 'organizationId', reason: 'required' }));
    }
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.redeemPoints,
      p.customerId === undefined ? undefined : asId(p.customerId),
    );
    if (!who.ok) return who;
    const program = await this.deps.programs.find(organizationId);
    if (!program.ok) return program;
    if (program.value === null) return err(EngagementErrors.LoyaltyNotConfigured());
    if (!program.value.isActive) return err(EngagementErrors.LoyaltyInactive());
    const written = await this.deps.accounts.redeem({
      organizationId,
      customerId: who.value.customerId,
      entryId: this.deps.ids.next<'LedgerEntryId'>(),
      points: p.points,
      invoiceId: p.invoiceId ? asId(p.invoiceId) : null,
      reference: p.reference ?? null,
      idempotencyKey: p.idempotencyKey,
      now: ctx.clock.now(),
    });
    if (!written.ok) return written;
    await publishFrom(this.deps, ctx, [written.value.account]);
    const entry = written.value.entries[0] ?? null;
    return ok({
      entry: entry ? toLedgerEntryDto(entry) : null,
      points: p.points,
      value: this.deps.accountingValue.valueOf(program.value, p.points).toJSON(),
      balance: entry?.balanceAfter ?? written.value.account?.balance ?? 0,
      replayed: written.value.replayed,
    });
  }
}
