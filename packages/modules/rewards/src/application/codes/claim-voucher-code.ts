import { asId, err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { RewardsErrors } from '../../domain/errors';
import { isPastExpiry } from '../../domain/voucher';
import { ClaimVoucherCodeInputSchema, type ClaimVoucherCodeInput, type VoucherDto } from '../../contracts/codes';
import { metaOf } from '../access';
import { type RewardsDeps } from '../deps';
import { toVoucherDto } from '../dto';
import { parseInput } from '../validate';

/**
 * A customer takes a voucher code into their wallet (`generated → claimed`, or `issued → claimed` for a
 * voucher already bound to them): a printed bulk code, or a gift voucher they accept. Needs a linked
 * customer record at the business.
 */
export class ClaimVoucherCodeUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'vouchers' | 'claimants'>) {}

  async execute(input: ClaimVoucherCodeInput, ctx: ActorContext): AsyncResult<VoucherDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ClaimVoucherCodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = asId<'OrganizationId'>(parsed.value.organizationId);
    const customer = await this.deps.claimants.customerFor(org, actor.value);
    if (!customer.ok) return customer;
    if (customer.value === null) return err(RewardsErrors.ClaimCustomerNotLinked({ organizationId: org }));
    const code = normalizeCode(parsed.value.code);
    const voucher = await this.deps.vouchers.findByCode(org, code);
    if (!voucher.ok) return voucher;
    const v = voucher.value;
    if (v === null) return err(RewardsErrors.CodeNotFound({ code }));
    if (v.customerId !== null && v.customerId !== customer.value) return err(RewardsErrors.NotForCustomer({ code }));
    if (v.status === 'redeemed') return err(RewardsErrors.AlreadyRedeemed({ code }));
    if (v.status === 'revoked') return err(RewardsErrors.VoucherRevoked({ code }));
    if (v.status === 'expired' || isPastExpiry(v, ctx.clock.now())) return err(RewardsErrors.Expired({ code }));
    if (v.status === 'claimed') return ok(toVoucherDto(v));
    const claimed = await this.deps.vouchers.claim(org, v.id, customer.value, metaOf(ctx));
    return claimed.ok ? ok(toVoucherDto(claimed.value)) : claimed;
  }
}
