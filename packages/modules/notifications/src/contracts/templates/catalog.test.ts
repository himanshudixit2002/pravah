import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES, type Locale } from '../../domain/locale';
import { TEMPLATE_KEYS, type TemplateDefinition, type TemplateKey } from '../../domain/templates';
import { TEMPLATES, createTemplateRegistry, type TemplateParams } from './index';

const ORG = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const ID2 = '33333333-3333-4333-8333-333333333333';

type Sample = {
  readonly [K in TemplateKey]: { params: TemplateParams<K>; expect: readonly string[] };
};

/** One params object per template plus the substrings that prove interpolation happened. */
const SAMPLES: Sample = {
  'order.status_changed': {
    params: {
      orderId: ID,
      organizationName: 'Chai Point',
      toStatus: 'shipped',
      trackingUrl: 'https://track.example/1',
    },
    expect: ['Chai Point', 'https://track.example/1'],
  },
  'claim.submitted': {
    params: {
      claimId: ID,
      organizationId: ORG,
      requiresReview: true,
      riskScore: 77,
      method: 'invoice_qr',
    },
    expect: ['77'],
  },
  'claim.approved': {
    params: { claimId: ID, organizationName: 'Chai Point', rewardSummary: '₹100 voucher' },
    expect: ['Chai Point', '₹100 voucher'],
  },
  'claim.rejected': {
    params: { claimId: ID, organizationName: 'Chai Point', reason: 'Invoice already claimed' },
    expect: ['Chai Point', 'Invoice already claimed'],
  },
  'voucher.issued': {
    params: {
      voucherId: ID,
      organizationName: 'Chai Point',
      value: { amount: '50000', currency: 'INR' },
      expiresAt: '2026-04-12T14:00:00.000Z',
    },
    expect: ['Chai Point', '₹500', '12'],
  },
  'voucher.expiring': {
    params: {
      voucherId: ID,
      organizationName: 'Chai Point',
      value: { amount: '120050', currency: 'INR' },
      expiresAt: '2026-04-12T14:00:00.000Z',
    },
    expect: ['Chai Point', '₹1,200.50', '2026'],
  },
  'voucher.expired': {
    params: { voucherId: ID, organizationName: 'Chai Point' },
    expect: ['Chai Point'],
  },
  'draw.reminder': {
    params: { drawId: ID, organizationName: 'Chai Point', scheduledAt: '2026-04-12T14:00:00.000Z' },
    expect: ['Chai Point', '7:30'],
  },
  'draw.completed': {
    params: { drawId: ID, organizationName: 'Chai Point' },
    expect: ['Chai Point'],
  },
  'winner.announced': {
    params: {
      drawId: ID,
      winnerId: ID2,
      organizationName: 'Chai Point',
      prizeName: 'Gold coin',
      claimDeadline: '2026-04-20T14:00:00.000Z',
    },
    expect: ['Gold coin', 'Chai Point', '20'],
  },
  'prize.claim_reminder': {
    params: {
      drawId: ID,
      winnerId: ID2,
      organizationName: 'Chai Point',
      prizeName: 'Gold coin',
      claimDeadline: '2026-04-20T14:00:00.000Z',
    },
    expect: ['Gold coin', 'Chai Point', '2026'],
  },
  'stock.low': {
    params: {
      organizationId: ORG,
      productId: ID,
      variantId: null,
      productName: 'Masala chai 250g',
      quantityOnHand: { scaled: '12000', unit: 'pcs' },
      reorderLevel: { scaled: '20000', unit: 'pcs' },
    },
    expect: ['Masala chai 250g', '12 pcs', '20 pcs'],
  },
  'invoice.overdue': {
    params: {
      organizationId: ORG,
      invoiceId: ID,
      invoiceNumber: 'INV/2026-27/0042',
      outstanding: { amount: '120000', currency: 'INR' },
      dueAt: '2026-04-01T00:00:00.000Z',
    },
    expect: ['INV/2026-27/0042', '₹1,200', '2026'],
  },
  'invoice.issued': {
    params: {
      invoiceId: ID,
      invoiceNumber: 'INV/2026-27/0042',
      organizationName: 'Chai Point',
      grandTotal: { amount: '99900', currency: 'INR' },
    },
    expect: ['INV/2026-27/0042', 'Chai Point', '₹999'],
  },
  'payment.received': {
    params: {
      organizationId: ORG,
      invoiceId: ID,
      amount: { amount: '50000', currency: 'INR' },
      method: 'upi',
      remaining: { amount: '25000', currency: 'INR' },
    },
    expect: ['₹500', 'UPI', '₹250'],
  },
  'plan.limit_reached': {
    params: { organizationId: ORG, limitKey: 'products', limit: 100, used: 100 },
    expect: ['100'],
  },
  'member.invited': {
    params: {
      organizationId: ORG,
      organizationName: 'Chai Point',
      roleName: 'Cashier',
      invitedByName: 'Asha',
      inviteUrl: 'https://pravah.example/invite/abc',
    },
    expect: ['Chai Point', 'Cashier', 'Asha'],
  },
  'login.new_device': {
    params: { deviceLabel: 'Pixel 9', ipAddress: '10.0.0.1', at: '2026-04-12T14:00:00.000Z' },
    expect: ['Pixel 9', '10.0.0.1', '12'],
  },
  'announcement.published': {
    params: {
      announcementId: ID,
      organizationId: ORG,
      organizationName: 'Chai Point',
      title: 'Diwali offer: 20% off',
    },
    expect: ['Chai Point', 'Diwali offer: 20% off'],
  },
};

function render(key: TemplateKey, locale: Locale) {
  const template = TEMPLATES[key] as TemplateDefinition;
  const parsed = template.parseParams(SAMPLES[key].params);
  if (!parsed.ok) throw new Error(`${key}: ${JSON.stringify(parsed.error.details)}`);
  return template.render(parsed.value, locale);
}

describe('template catalog', () => {
  it('covers every template key exactly once', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual([...TEMPLATE_KEYS].sort());
    for (const key of TEMPLATE_KEYS) expect(TEMPLATES[key].key).toBe(key);
    expect(createTemplateRegistry().keys()).toHaveLength(TEMPLATE_KEYS.length);
  });

  for (const key of TEMPLATE_KEYS) {
    describe(key, () => {
      for (const locale of SUPPORTED_LOCALES) {
        it(`renders ${locale} with params interpolated`, () => {
          const out = render(key, locale);
          const text = `${out.title} ${out.body}`;
          expect(out.title.trim().length).toBeGreaterThan(0);
          expect(out.body.trim().length).toBeGreaterThan(0);
          for (const fragment of SAMPLES[key].expect) expect(text).toContain(fragment);
          expect(JSON.parse(JSON.stringify(out.data))).toEqual(out.data);
        });
      }

      it('differs between the two locales', () => {
        const en = render(key, 'en-IN');
        const hi = render(key, 'hi-IN');
        expect(`${en.title}${en.body}`).not.toBe(`${hi.title}${hi.body}`);
        expect(/[ऀ-ॿ]/.test(`${hi.title} ${hi.body}`)).toBe(true);
      });

      it('rejects invalid params', () => {
        const template = TEMPLATES[key] as TemplateDefinition;
        const parsed = template.parseParams({ nonsense: true });
        expect(parsed.ok).toBe(false);
        if (!parsed.ok) expect(parsed.error.code).toBe('NOTIFICATION_TEMPLATE_PARAMS_INVALID');
      });
    });
  }

  it('links to the exact screen', () => {
    expect(render('order.status_changed', 'en-IN').deepLink).toBe(`/orders/${ID}`);
    expect(render('claim.submitted', 'en-IN').deepLink).toBe(`/business/${ORG}/claims/${ID}`);
    expect(render('claim.approved', 'en-IN').deepLink).toBe(`/claims/${ID}`);
    expect(render('voucher.issued', 'en-IN').deepLink).toBe(`/wallet/vouchers/${ID}`);
    expect(render('draw.reminder', 'en-IN').deepLink).toBe(`/draws/${ID}`);
    expect(render('winner.announced', 'en-IN').deepLink).toBe(`/draws/${ID}/winners/${ID2}`);
    expect(render('stock.low', 'en-IN').deepLink).toBe(`/business/${ORG}/inventory/products/${ID}`);
    expect(render('invoice.overdue', 'en-IN').deepLink).toBe(`/business/${ORG}/invoices/${ID}`);
    expect(render('invoice.issued', 'en-IN').deepLink).toBe(`/purchases/${ID}`);
    expect(render('plan.limit_reached', 'en-IN').deepLink).toBe(
      `/business/${ORG}/settings/billing`,
    );
    expect(render('member.invited', 'en-IN').deepLink).toBe('https://pravah.example/invite/abc');
    expect(render('login.new_device', 'en-IN').deepLink).toBe('/settings/security');
    expect(render('announcement.published', 'en-IN').deepLink).toBe(
      `/businesses/${ORG}/announcements/${ID}`,
    );
  });

  it('declares priorities, digests and channels as designed', () => {
    expect(TEMPLATES['login.new_device'].priority).toBe('high');
    expect(TEMPLATES['winner.announced'].priority).toBe('high');
    expect(TEMPLATES['order.status_changed'].priority).toBe('normal');
    expect(TEMPLATES['stock.low'].digest).toEqual({ windowMinutes: 60 });
    expect(TEMPLATES['invoice.overdue'].digest).toEqual({ windowMinutes: 60 });
    expect(TEMPLATES['voucher.expired'].channels).toEqual(['in_app']);
    expect(TEMPLATES['member.invited'].channels).toContain('email');
    expect(TEMPLATES['login.new_device'].channels).toContain('email');
  });

  it('handles the optional branches of each template', () => {
    const order = TEMPLATES['order.status_changed'];
    expect(
      order.render({ ...SAMPLES['order.status_changed'].params, toStatus: 'placed' }, 'en-IN').body,
    ).toBe('Your order has been placed.');
    expect(
      order.render(
        { ...SAMPLES['order.status_changed'].params, toStatus: 'delivered', trackingUrl: null },
        'hi-IN',
      ).body,
    ).toBe('आपका ऑर्डर डिलीवर हो गया है।');
    expect(
      TEMPLATES['claim.submitted'].render(
        { ...SAMPLES['claim.submitted'].params, requiresReview: false },
        'en-IN',
      ).title,
    ).toBe('New claim received');
    expect(
      TEMPLATES['claim.approved'].render(
        { ...SAMPLES['claim.approved'].params, rewardSummary: null },
        'en-IN',
      ).body,
    ).toBe('Chai Point approved your claim.');
    expect(
      TEMPLATES['voucher.issued'].render(
        { ...SAMPLES['voucher.issued'].params, value: null, expiresAt: null },
        'en-IN',
      ).body,
    ).toBe('Chai Point gave you a voucher.');
    expect(
      TEMPLATES['voucher.expiring'].render(
        { ...SAMPLES['voucher.expiring'].params, value: null },
        'en-IN',
      ).body,
    ).toContain('Your voucher from Chai Point');
    expect(
      TEMPLATES['winner.announced'].render(
        { ...SAMPLES['winner.announced'].params, claimDeadline: null },
        'en-IN',
      ).body,
    ).not.toContain('Claim it by');
    expect(
      TEMPLATES['stock.low'].render({ ...SAMPLES['stock.low'].params, productName: null }, 'en-IN')
        .body,
    ).toContain('A product is down to');
    expect(
      TEMPLATES['invoice.overdue'].render(
        { ...SAMPLES['invoice.overdue'].params, invoiceNumber: null },
        'en-IN',
      ).body,
    ).toContain('An invoice is overdue');
    expect(
      TEMPLATES['payment.received'].render(
        { ...SAMPLES['payment.received'].params, remaining: { amount: '0', currency: 'INR' } },
        'en-IN',
      ).body,
    ).toContain('fully paid');
    expect(
      TEMPLATES['plan.limit_reached'].render(
        { ...SAMPLES['plan.limit_reached'].params, limitKey: 'custom_limit' },
        'en-IN',
      ).body,
    ).toContain('custom_limit');
    expect(
      TEMPLATES['member.invited'].render(
        { ...SAMPLES['member.invited'].params, invitedByName: null },
        'en-IN',
      ).body,
    ).toContain('You are invited');
    expect(
      TEMPLATES['login.new_device'].render(
        { ...SAMPLES['login.new_device'].params, deviceLabel: null, ipAddress: null },
        'en-IN',
      ).body,
    ).toContain('a new device');
  });

  it('renders dates in the requested time zone', () => {
    const utc = TEMPLATES['draw.reminder'].render(SAMPLES['draw.reminder'].params, 'en-IN', {
      timezone: 'UTC',
    });
    expect(utc.body).toContain('2:00 pm');
    const ist = TEMPLATES['draw.reminder'].render(SAMPLES['draw.reminder'].params, 'en-IN');
    expect(ist.body).toContain('7:30 pm');
  });

  it('rejects unknown currencies and units', () => {
    expect(
      TEMPLATES['invoice.issued'].parseParams({
        ...SAMPLES['invoice.issued'].params,
        grandTotal: { amount: '1', currency: 'XXX' },
      }).ok,
    ).toBe(false);
    expect(
      TEMPLATES['stock.low'].parseParams({
        ...SAMPLES['stock.low'].params,
        quantityOnHand: { scaled: '1', unit: 'parsec' },
      }).ok,
    ).toBe(false);
  });
});
