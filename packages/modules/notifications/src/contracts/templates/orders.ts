import { OrderStatusSchema } from '@pravah/events';
import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { type Locale, type Localized } from '../../domain/locale';
import { defineTemplate } from '../../domain/templates';
import { IdParam, NonEmptyString, params, t } from './shared';

export const OrderStatusChangedParams = z.object({
  orderId: IdParam,
  organizationName: NonEmptyString,
  toStatus: OrderStatusSchema,
  trackingUrl: z.string().url().nullable(),
});

type OrderStatus = z.infer<typeof OrderStatusSchema>;

const STATUS_BODY: Readonly<Record<OrderStatus, Localized<string>>> = {
  placed: { 'en-IN': 'Your order has been placed.', 'hi-IN': 'आपका ऑर्डर मिल गया है।' },
  confirmed: { 'en-IN': 'Your order is confirmed.', 'hi-IN': 'आपका ऑर्डर कन्फ़र्म हो गया है।' },
  packed: { 'en-IN': 'Your order is packed.', 'hi-IN': 'आपका ऑर्डर पैक हो गया है।' },
  shipped: { 'en-IN': 'Your order has been shipped.', 'hi-IN': 'आपका ऑर्डर भेज दिया गया है।' },
  out_for_delivery: {
    'en-IN': 'Your order is out for delivery.',
    'hi-IN': 'आपका ऑर्डर डिलीवरी के लिए निकल चुका है।',
  },
  delivered: { 'en-IN': 'Your order was delivered.', 'hi-IN': 'आपका ऑर्डर डिलीवर हो गया है।' },
  cancelled: { 'en-IN': 'Your order was cancelled.', 'hi-IN': 'आपका ऑर्डर रद्द कर दिया गया है।' },
  returned: { 'en-IN': 'Your order was returned.', 'hi-IN': 'आपका ऑर्डर वापस कर दिया गया है।' },
};

function body(status: OrderStatus, trackingUrl: string | null, locale: Locale): string {
  const base = STATUS_BODY[status][locale];
  if (!trackingUrl || (status !== 'shipped' && status !== 'out_for_delivery')) return base;
  return `${base} ${t(locale, { 'en-IN': 'Track it here:', 'hi-IN': 'यहाँ ट्रैक करें:' })} ${trackingUrl}`;
}

export const orderStatusChanged = defineTemplate('order.status_changed', 1, {
  category: 'orders',
  channels: ['push', 'in_app'],
  params: params(OrderStatusChangedParams),
  render: (p, locale) => ({
    title: t(locale, {
      'en-IN': `Order update from ${p.organizationName}`,
      'hi-IN': `${p.organizationName} से ऑर्डर अपडेट`,
    }),
    body: body(p.toStatus, p.trackingUrl, locale),
    deepLink: deepLinks.order(p.orderId),
    data: { orderId: p.orderId, status: p.toStatus },
  }),
});
