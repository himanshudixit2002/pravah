import { IsoDateTimeSchema, PaymentMethodSchema } from '@pravah/events';
import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { type Locale, type Localized } from '../../domain/locale';
import { defineTemplate } from '../../domain/templates';
import { formatDate } from '../../domain/time';
import {
  IdParam,
  MoneyParamSchema,
  NonEmptyString,
  QuantityParamSchema,
  formatMoney,
  formatQuantity,
  params,
  t,
} from './shared';

export const StockLowParams = z.object({
  organizationId: IdParam,
  productId: IdParam,
  variantId: IdParam.nullable(),
  productName: NonEmptyString.nullable(),
  quantityOnHand: QuantityParamSchema,
  reorderLevel: QuantityParamSchema,
});

/** Batched: a stock take that trips twenty products becomes one push. */
export const stockLow = defineTemplate('stock.low', 1, {
  category: 'inventory',
  channels: ['push', 'in_app'],
  digest: { windowMinutes: 60 },
  params: params(StockLowParams),
  render: (p, locale) => {
    const what = p.productName ?? t(locale, { 'en-IN': 'A product', 'hi-IN': 'एक प्रोडक्ट' });
    return {
      title: t(locale, { 'en-IN': 'Low stock', 'hi-IN': 'स्टॉक कम है' }),
      body: t(locale, {
        'en-IN': `${what} is down to ${formatQuantity(p.quantityOnHand)} (reorder level ${formatQuantity(p.reorderLevel)}).`,
        'hi-IN': `${what} का स्टॉक ${formatQuantity(p.quantityOnHand)} रह गया है (रीऑर्डर स्तर ${formatQuantity(p.reorderLevel)})।`,
      }),
      deepLink: deepLinks.businessProduct(p.organizationId, p.productId),
      data: { organizationId: p.organizationId, productId: p.productId, variantId: p.variantId },
    };
  },
});

export const InvoiceOverdueParams = z.object({
  organizationId: IdParam,
  invoiceId: IdParam,
  invoiceNumber: NonEmptyString.nullable(),
  outstanding: MoneyParamSchema,
  dueAt: IsoDateTimeSchema,
});

export const invoiceOverdue = defineTemplate('invoice.overdue', 1, {
  category: 'invoices',
  channels: ['push', 'in_app'],
  digest: { windowMinutes: 60 },
  params: params(InvoiceOverdueParams),
  render: (p, locale, options) => {
    const label = p.invoiceNumber
      ? t(locale, { 'en-IN': `Invoice ${p.invoiceNumber}`, 'hi-IN': `इनवॉइस ${p.invoiceNumber}` })
      : t(locale, { 'en-IN': 'An invoice', 'hi-IN': 'एक इनवॉइस' });
    const due = formatDate(new Date(p.dueAt), locale, options?.timezone);
    return {
      title: t(locale, { 'en-IN': 'Invoice overdue', 'hi-IN': 'इनवॉइस की तारीख निकल गई' }),
      body: t(locale, {
        'en-IN': `${label} is overdue: ${formatMoney(p.outstanding, locale)} outstanding since ${due}.`,
        'hi-IN': `${label} बकाया है: ${due} से ${formatMoney(p.outstanding, locale)} बाकी।`,
      }),
      deepLink: deepLinks.businessInvoice(p.organizationId, p.invoiceId),
      data: { organizationId: p.organizationId, invoiceId: p.invoiceId },
    };
  },
});

export const InvoiceIssuedParams = z.object({
  invoiceId: IdParam,
  invoiceNumber: NonEmptyString,
  organizationName: NonEmptyString,
  grandTotal: MoneyParamSchema,
});

/** To the customer who linked their account to the business's customer record. */
export const invoiceIssued = defineTemplate('invoice.issued', 1, {
  category: 'invoices',
  channels: ['push', 'in_app'],
  params: params(InvoiceIssuedParams),
  render: (p, locale) => ({
    title: t(locale, {
      'en-IN': `Invoice ${p.invoiceNumber} from ${p.organizationName}`,
      'hi-IN': `${p.organizationName} से इनवॉइस ${p.invoiceNumber}`,
    }),
    body: t(locale, {
      'en-IN': `Total ${formatMoney(p.grandTotal, locale)}. Tap to view it or claim your rewards.`,
      'hi-IN': `कुल ${formatMoney(p.grandTotal, locale)}। देखने या इनाम क्लेम करने के लिए टैप करें।`,
    }),
    deepLink: deepLinks.purchase(p.invoiceId),
    data: { invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber },
  }),
});

const METHOD_LABEL: Readonly<Record<z.infer<typeof PaymentMethodSchema>, Localized<string>>> = {
  cash: { 'en-IN': 'cash', 'hi-IN': 'नकद' },
  upi: { 'en-IN': 'UPI', 'hi-IN': 'UPI' },
  card: { 'en-IN': 'card', 'hi-IN': 'कार्ड' },
  netbanking: { 'en-IN': 'net banking', 'hi-IN': 'नेट बैंकिंग' },
  wallet: { 'en-IN': 'wallet', 'hi-IN': 'वॉलेट' },
  bank_transfer: { 'en-IN': 'bank transfer', 'hi-IN': 'बैंक ट्रांसफ़र' },
  cheque: { 'en-IN': 'cheque', 'hi-IN': 'चेक' },
  credit: { 'en-IN': 'credit', 'hi-IN': 'उधार' },
  other: { 'en-IN': 'other', 'hi-IN': 'अन्य' },
};

export const PaymentReceivedParams = z.object({
  organizationId: IdParam,
  invoiceId: IdParam,
  amount: MoneyParamSchema,
  method: PaymentMethodSchema,
  remaining: MoneyParamSchema,
});

function remainingText(p: z.infer<typeof PaymentReceivedParams>, locale: Locale): string {
  if (p.remaining.amount === '0') {
    return t(locale, { 'en-IN': 'The invoice is fully paid.', 'hi-IN': 'इनवॉइस पूरा चुक गया।' });
  }
  return t(locale, {
    'en-IN': `${formatMoney(p.remaining, locale)} remaining.`,
    'hi-IN': `${formatMoney(p.remaining, locale)} बाकी है।`,
  });
}

export const paymentReceived = defineTemplate('payment.received', 1, {
  category: 'invoices',
  channels: ['push', 'in_app'],
  params: params(PaymentReceivedParams),
  render: (p, locale) => ({
    title: t(locale, { 'en-IN': 'Payment received', 'hi-IN': 'भुगतान मिला' }),
    body: t(locale, {
      'en-IN': `${formatMoney(p.amount, locale)} received by ${METHOD_LABEL[p.method][locale]}. ${remainingText(p, locale)}`,
      'hi-IN': `${METHOD_LABEL[p.method][locale]} से ${formatMoney(p.amount, locale)} मिले। ${remainingText(p, locale)}`,
    }),
    deepLink: deepLinks.businessInvoice(p.organizationId, p.invoiceId),
    data: { organizationId: p.organizationId, invoiceId: p.invoiceId },
  }),
});

export const PlanLimitReachedParams = z.object({
  organizationId: IdParam,
  limitKey: NonEmptyString,
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
});

const LIMIT_LABEL: Readonly<Record<string, Localized<string>>> = {
  locations: { 'en-IN': 'locations', 'hi-IN': 'लोकेशन' },
  staff: { 'en-IN': 'team members', 'hi-IN': 'टीम सदस्य' },
  products: { 'en-IN': 'products', 'hi-IN': 'प्रोडक्ट' },
  invoices_per_month: { 'en-IN': 'invoices this month', 'hi-IN': 'इस महीने के इनवॉइस' },
  active_campaigns: { 'en-IN': 'active campaigns', 'hi-IN': 'सक्रिय कैंपेन' },
};

export const planLimitReached = defineTemplate('plan.limit_reached', 1, {
  category: 'plan',
  channels: ['push', 'in_app'],
  params: params(PlanLimitReachedParams),
  render: (p, locale) => {
    const label = LIMIT_LABEL[p.limitKey]?.[locale] ?? p.limitKey;
    return {
      title: t(locale, { 'en-IN': 'Plan limit reached', 'hi-IN': 'प्लान की सीमा पूरी' }),
      body: t(locale, {
        'en-IN': `You have used ${p.used} of ${p.limit} ${label}. Upgrade to keep going.`,
        'hi-IN': `आपने ${p.limit} में से ${p.used} ${label} इस्तेमाल कर लिए हैं। आगे बढ़ने के लिए अपग्रेड करें।`,
      }),
      deepLink: deepLinks.businessBilling(p.organizationId),
      data: { organizationId: p.organizationId, limitKey: p.limitKey },
    };
  },
});
