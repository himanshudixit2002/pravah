import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { JobBatchInputSchema, type JobBatchInput } from '../../contracts/codes';
import { metaOf, requireService } from '../access';
import { type RewardsDeps } from '../deps';
import { parseInput } from '../validate';

const DAY_MS = 86_400_000;

/** `ExpireVouchers` (daily job, service role): open vouchers past their expiry become `expired` (`VoucherExpired`). */
export class ExpireVouchersUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'vouchers'>) {}

  async execute(input: JobBatchInput, ctx: ActorContext): AsyncResult<{ readonly expired: number }> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(JobBatchInputSchema, input);
    if (!parsed.ok) return parsed;
    const expired = await this.deps.vouchers.expireDue(parsed.value.limit, metaOf(ctx));
    return expired.ok ? ok({ expired: expired.value }) : expired;
  }
}

/**
 * `SendExpiryReminders` (daily job, service role): one `VoucherExpiring` per customer-bound voucher that
 * expires within `reminderDays`; notifications turns it into a push and an inbox message.
 */
export class SendExpiryRemindersUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'vouchers' | 'config'>) {}

  async execute(input: JobBatchInput, ctx: ActorContext): AsyncResult<{ readonly reminded: number }> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(JobBatchInputSchema, input);
    if (!parsed.ok) return parsed;
    const reminded = await this.deps.vouchers.remindExpiring(
      this.deps.config.reminderDays * DAY_MS,
      parsed.value.limit,
      metaOf(ctx),
    );
    return reminded.ok ? ok({ reminded: reminded.value }) : reminded;
  }
}
