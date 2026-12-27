import { asId, err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { RewardsErrors } from '../../domain/errors';
import { parseVoucherQr, voucherQrMessage } from '../../domain/qr';
import { reasonError } from '../../domain/redemption';
import { PERMISSIONS } from '../../domain/types';
import { RedeemVoucherInputSchema, type RedeemVoucherInput, type RedemptionDto } from '../../contracts/codes';
import { metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { moneyDto } from '../dto';
import { parseInput } from '../validate';
import { inspectCode, type LookupDeps } from './code-lookup';

/**
 * In-store redemption after billing (`RedeemVoucher`): the cashier scans the customer's signed voucher QR
 * (or types the code) against an issued invoice. The signature is verified before anything else; the
 * redemption itself is atomic in `rewards_redeem` (row lock, status, idempotency key) and books a
 * `promotional_expense` (`VoucherRedeemed`). Clear reasons on refusal.
 */
export class RedeemVoucherUseCase {
  constructor(private readonly deps: LookupDeps & Pick<RewardsDeps, 'qrSigner'>) {}

  async execute(input: RedeemVoucherInput, ctx: ActorContext): AsyncResult<RedemptionDto> {
    const orgId = requireMember(ctx, PERMISSIONS.voucherRedeem);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RedeemVoucherInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const code = await this.codeOf(orgId.value, v.qrPayload, v.code);
    if (!code.ok) return code;
    const customerId = v.customerId ? asId<'CustomerId'>(v.customerId) : null;
    const now = ctx.clock.now();
    const inspection = await inspectCode(this.deps, {
      organizationId: orgId.value,
      code: code.value,
      route: 'after_billing',
      cart: null,
      customerId,
      branchId: v.branchId ?? null,
      appliedCampaignIds: [],
      invoiceId: v.invoiceId ?? null,
      now,
    });
    if (!inspection.ok) return inspection;
    const found = inspection.value;
    if (found === null) return err(RewardsErrors.CodeNotFound({ code: code.value }));
    if (found.kind !== 'voucher') return err(RewardsErrors.CodeInvalid({ reason: 'coupons are applied at checkout' }));
    // A retry of an earlier redemption reads as ALREADY_REDEEMED here: let the atomic function decide,
    // it replays the first result for the same idempotency key and refuses any other.
    const blocking = found.verdict.reasons.filter((r) => r !== 'ALREADY_REDEEMED');
    const first = blocking[0];
    if (first !== undefined) return err(reasonError(first, { code: code.value, reasons: found.verdict.reasons }));
    const redeemed = await this.deps.redemptions.redeemVoucher(
      {
        organizationId: orgId.value,
        voucherId: found.voucher.id,
        customerId,
        invoiceId: v.invoiceId ?? null,
        branchId: v.branchId ?? null,
        idempotencyKey: v.idempotencyKey,
      },
      metaOf(ctx),
    );
    if (!redeemed.ok) return redeemed;
    const r = redeemed.value;
    return ok({
      voucherId: r.voucher.id,
      code: r.voucher.code,
      campaignId: r.voucher.campaignId,
      value: moneyDto(r.value),
      treatment: r.treatment,
      invoiceId: r.voucher.redeemedInvoiceId,
      redeemedAt: (r.voucher.redeemedAt ?? now).toISOString(),
      replayed: r.replayed,
    });
  }

  /** The voucher's code, from a verified QR payload of this organization or from the typed code. */
  private async codeOf(org: OrganizationId, qrPayload: string | undefined, typed: string | undefined): AsyncResult<string> {
    if (qrPayload === undefined) return ok(normalizeCode(typed ?? ''));
    const qr = parseVoucherQr(qrPayload);
    if (qr?.organizationId !== org) return err(RewardsErrors.VoucherQrInvalid());
    const valid = await this.deps.qrSigner.verify(voucherQrMessage(qr.organizationId, qr.voucherId), qr.signature);
    if (!valid) return err(RewardsErrors.VoucherQrInvalid());
    const voucher = await this.deps.vouchers.findById(org, asId(qr.voucherId));
    if (!voucher.ok) return voucher;
    return voucher.value === null ? err(RewardsErrors.VoucherQrInvalid()) : ok(voucher.value.code);
  }
}
