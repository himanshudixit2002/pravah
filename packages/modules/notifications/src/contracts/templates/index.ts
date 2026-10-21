import {
  type TemplateDefinition,
  type TemplateKey,
  type TemplateParamsOf,
  TemplateRegistry,
} from '../../domain/templates';
import { loginNewDevice, memberInvited } from './account';
import { announcementPublished } from './announcements';
import {
  invoiceIssued,
  invoiceOverdue,
  paymentReceived,
  planLimitReached,
  stockLow,
} from './business';
import { claimApproved, claimRejected, claimSubmitted } from './claims';
import { drawCompleted, drawReminder, prizeClaimReminder, winnerAnnounced } from './draws';
import { orderStatusChanged } from './orders';
import { voucherExpired, voucherExpiring, voucherIssued } from './vouchers';

/**
 * The catalog: every key in `TEMPLATE_KEYS` must appear here (the `satisfies` check fails the build
 * otherwise), so `notify({ templateKey })` is typed end to end.
 */
export const TEMPLATES = {
  'order.status_changed': orderStatusChanged,
  'claim.submitted': claimSubmitted,
  'claim.approved': claimApproved,
  'claim.rejected': claimRejected,
  'voucher.issued': voucherIssued,
  'voucher.expiring': voucherExpiring,
  'voucher.expired': voucherExpired,
  'draw.reminder': drawReminder,
  'draw.completed': drawCompleted,
  'winner.announced': winnerAnnounced,
  'prize.claim_reminder': prizeClaimReminder,
  'stock.low': stockLow,
  'invoice.overdue': invoiceOverdue,
  'invoice.issued': invoiceIssued,
  'payment.received': paymentReceived,
  'plan.limit_reached': planLimitReached,
  'member.invited': memberInvited,
  'login.new_device': loginNewDevice,
  'announcement.published': announcementPublished,
} as const satisfies { readonly [K in TemplateKey]: TemplateDefinition<K, unknown> };

export type TemplateCatalog = typeof TEMPLATES;

/** Params accepted by a template key, inferred from its Zod schema. */
export type TemplateParams<K extends TemplateKey> = TemplateParamsOf<TemplateCatalog[K]>;

export function createTemplateRegistry(): TemplateRegistry {
  return new TemplateRegistry(Object.values(TEMPLATES));
}

export * from './account';
export * from './announcements';
export * from './business';
export * from './claims';
export * from './draws';
export * from './orders';
export {
  MoneyParamSchema,
  QuantityParamSchema,
  type MoneyParam,
  type QuantityParam,
} from './shared';
export * from './vouchers';
