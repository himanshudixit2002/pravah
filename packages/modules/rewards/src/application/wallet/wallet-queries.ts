import {
  asId,
  err,
  normalizePageRequest,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { encodeVoucherQr, voucherQrMessage } from '../../domain/qr';
import { PERMISSIONS } from '../../domain/types';
import { isOpen, isPastExpiry } from '../../domain/voucher';
import { assembleWallet, walletState, type WalletEntry } from '../../domain/wallet';
import {
  ListVouchersInputSchema,
  type ListVouchersInput,
  type VoucherPageDto,
} from '../../contracts/codes';
import {
  VoucherQrInputSchema,
  type VoucherQrDto,
  type VoucherQrInput,
  type WalletDto,
} from '../../contracts/wallet';
import { requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { toVoucherDto, toWalletItemDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Customer side: every coupon and voucher across businesses, grouped active (soonest expiry first, for
 * countdowns), used, expired and revoked. Active vouchers carry their signed QR payload for the counter.
 */
export class GetWalletQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'wallet' | 'qrSigner'>) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<WalletDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const entries = await this.deps.wallet.listForUser(actor.value);
    if (!entries.ok) return entries;
    const now = ctx.clock.now();
    const groups = assembleWallet(entries.value, now);
    const toDto = async (entry: WalletEntry) => {
      const active = entry.kind === 'voucher' && walletState(entry, now) === 'active';
      const qr = active
        ? encodeVoucherQr(entry.organizationId, entry.id, await this.deps.qrSigner.sign(voucherQrMessage(entry.organizationId, entry.id)))
        : null;
      return toWalletItemDto(entry, now, qr);
    };
    return ok({
      active: await Promise.all(groups.active.map(toDto)),
      used: await Promise.all(groups.used.map(toDto)),
      expired: await Promise.all(groups.expired.map(toDto)),
      revoked: await Promise.all(groups.revoked.map(toDto)),
    });
  }
}

/** Customer side: the signed QR of one of my vouchers, refused once it can no longer be used. */
export class GetVoucherQrQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'wallet' | 'qrSigner'>) {}

  async execute(input: VoucherQrInput, ctx: ActorContext): AsyncResult<VoucherQrDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(VoucherQrInputSchema, input);
    if (!parsed.ok) return parsed;
    const voucher = await this.deps.wallet.findVoucherForUser(actor.value, asId(parsed.value.voucherId));
    if (!voucher.ok) return voucher;
    const v = voucher.value;
    if (v === null) return err(RewardsErrors.VoucherNotFound({ voucherId: parsed.value.voucherId }));
    if (!isOpen(v) || isPastExpiry(v, ctx.clock.now())) {
      return err(v.status === 'redeemed' ? RewardsErrors.AlreadyRedeemed() : RewardsErrors.Expired());
    }
    const signature = await this.deps.qrSigner.sign(voucherQrMessage(v.organizationId, v.id));
    return ok({
      voucherId: v.id,
      payload: encodeVoucherQr(v.organizationId, v.id, signature),
      code: v.code,
      expiresAt: v.expiresAt?.toISOString() ?? null,
    });
  }
}

/** Business side: vouchers by campaign, status, customer or code (newest first). */
export class ListVouchersQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'vouchers'>) {}

  async execute(input: ListVouchersInput, ctx: ActorContext): AsyncResult<VoucherPageDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignView, PERMISSIONS.voucherRedeem]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListVouchersInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const page = await this.deps.vouchers.list(
      orgId.value,
      {
        campaignId: v.campaignId ? asId(v.campaignId) : undefined,
        status: v.status,
        customerId: v.customerId ? asId(v.customerId) : undefined,
        code: v.code,
      },
      normalizePageRequest(v),
    );
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toVoucherDto), nextCursor: page.value.nextCursor });
  }
}
