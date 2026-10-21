import { IsoDateTimeSchema } from '@pravah/events';
import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { type Locale } from '../../domain/locale';
import { defineTemplate } from '../../domain/templates';
import { formatDate } from '../../domain/time';
import { IdParam, MoneyParamSchema, NonEmptyString, formatMoney, params, t } from './shared';

export const VoucherIssuedParams = z.object({
  voucherId: IdParam,
  organizationName: NonEmptyString,
  value: MoneyParamSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
});

function validity(expiresAt: string | null, locale: Locale, timezone?: string): string {
  if (!expiresAt) return '';
  const date = formatDate(new Date(expiresAt), locale, timezone);
  return t(locale, { 'en-IN': ` Valid till ${date}.`, 'hi-IN': ` ${date} तक मान्य।` });
}

export const voucherIssued = defineTemplate('voucher.issued', 1, {
  category: 'vouchers',
  channels: ['push', 'in_app'],
  params: params(VoucherIssuedParams),
  render: (p, locale, options) => {
    const worth = p.value ? formatMoney(p.value, locale) : null;
    return {
      title: t(locale, { 'en-IN': 'You got a voucher!', 'hi-IN': 'आपको वाउचर मिला!' }),
      body:
        (worth
          ? t(locale, {
              'en-IN': `${p.organizationName} gave you a voucher worth ${worth}.`,
              'hi-IN': `${p.organizationName} ने आपको ${worth} का वाउचर दिया है।`,
            })
          : t(locale, {
              'en-IN': `${p.organizationName} gave you a voucher.`,
              'hi-IN': `${p.organizationName} ने आपको एक वाउचर दिया है।`,
            })) + validity(p.expiresAt, locale, options?.timezone),
      deepLink: deepLinks.voucher(p.voucherId),
      data: { voucherId: p.voucherId },
    };
  },
});

export const VoucherExpiringParams = z.object({
  voucherId: IdParam,
  organizationName: NonEmptyString,
  value: MoneyParamSchema.nullable(),
  expiresAt: IsoDateTimeSchema,
});

export const voucherExpiring = defineTemplate('voucher.expiring', 1, {
  category: 'vouchers',
  channels: ['push', 'in_app'],
  params: params(VoucherExpiringParams),
  render: (p, locale, options) => {
    const date = formatDate(new Date(p.expiresAt), locale, options?.timezone);
    const worth = p.value ? ` ${formatMoney(p.value, locale)}` : '';
    return {
      title: t(locale, { 'en-IN': 'Voucher expiring soon', 'hi-IN': 'वाउचर जल्द खत्म होगा' }),
      body: t(locale, {
        'en-IN': `Your${worth} voucher from ${p.organizationName} expires on ${date}. Use it before then.`,
        'hi-IN': `${p.organizationName} का आपका${worth} वाउचर ${date} को खत्म हो रहा है। उससे पहले इस्तेमाल करें।`,
      }),
      deepLink: deepLinks.voucher(p.voucherId),
      data: { voucherId: p.voucherId, expiresAt: p.expiresAt },
    };
  },
});

export const VoucherExpiredParams = z.object({
  voucherId: IdParam,
  organizationName: NonEmptyString,
});

/** Inbox only: nobody wants a push about something they can no longer use. */
export const voucherExpired = defineTemplate('voucher.expired', 1, {
  category: 'vouchers',
  channels: ['in_app'],
  params: params(VoucherExpiredParams),
  render: (p, locale) => ({
    title: t(locale, { 'en-IN': 'Voucher expired', 'hi-IN': 'वाउचर खत्म हो गया' }),
    body: t(locale, {
      'en-IN': `Your voucher from ${p.organizationName} has expired.`,
      'hi-IN': `${p.organizationName} का आपका वाउचर खत्म हो गया है।`,
    }),
    deepLink: deepLinks.voucher(p.voucherId),
    data: { voucherId: p.voucherId },
  }),
});
