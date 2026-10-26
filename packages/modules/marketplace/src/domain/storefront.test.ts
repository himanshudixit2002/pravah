import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Storefront, defaultStorefrontSettings, holidayDates } from './storefront';
import { defaultDelivery } from './storefront-settings';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const NOW = new Date('2026-10-26T09:00:00.000Z');
const LATER = new Date('2026-10-26T10:00:00.000Z');
const FILE_1 = asId<'FileId'>('40000000-0000-4000-8000-000000000001');
const FILE_2 = asId<'FileId'>('40000000-0000-4000-8000-000000000002');

function fresh(): Storefront {
  return Storefront.initial(ORG, NOW);
}

function expectInvalid(
  result: { ok: boolean; error?: { code: string } },
  code = 'VALIDATION_FAILED',
) {
  expect(result.ok).toBe(false);
  expect(result.error?.code).toBe(code);
}

describe('Storefront', () => {
  it('starts from free defaults at version 0', () => {
    const storefront = fresh();
    expect(storefront.version).toBe(0);
    expect(storefront.props).toMatchObject({
      themePreset: 'calm',
      orderingMode: 'enquiry',
      isPublished: true,
      galleryFileIds: [],
    });
    expect(storefront.usesCustomTheme).toBe(false);
    expect(defaultStorefrontSettings().delivery.deliveryFee.equals(Money.zero('INR'))).toBe(true);
  });

  it('applies a patch, normalises values and stamps the update time', () => {
    const storefront = fresh();
    const result = storefront.update(
      {
        themePreset: 'festive',
        hero: { title: '  Chai Point ', subtitle: null, imageFileId: FILE_1, ctaLabel: 'Order' },
        story: '  Since 1998  ',
        galleryFileIds: [FILE_1, FILE_2, FILE_1],
        contact: {
          phone: '+91 98765-43210',
          whatsapp: null,
          email: ' Hello@ChaiPoint.in ',
          website: 'https://chaipoint.in',
          showCall: true,
          showWhatsapp: false,
          showDirections: true,
        },
        social: { instagram: 'https://instagram.com/chaipoint' },
        hours: {
          mon: [
            { open: '16:00', close: '21:00' },
            { open: '08:00', close: '12:00' },
          ],
        },
        holidays: [{ date: '2026-11-08', label: 'Diwali' }],
        seo: {
          title: 'Chai',
          description: null,
          keywords: ['Tea', 'tea ', 'Chai'],
          ogImageFileId: null,
        },
      },
      LATER,
    );
    expect(result.ok).toBe(true);
    const p = storefront.props;
    expect(p.hero.title).toBe('Chai Point');
    expect(p.story).toBe('Since 1998');
    expect(p.galleryFileIds).toEqual([FILE_1, FILE_2]);
    expect(p.contact.phone).toBe('+919876543210');
    expect(p.contact.email).toBe('hello@chaipoint.in');
    expect(p.hours.mon?.[0]).toEqual({ open: '08:00', close: '12:00' });
    expect(p.seo.keywords).toEqual(['tea', 'chai']);
    expect(p.updatedAt).toEqual(LATER);
    expect(storefront.usesCustomTheme).toBe(true);
    expect(holidayDates(p.holidays)).toEqual(['2026-11-08']);
  });

  it('keeps keys the patch leaves out and clears the story with null', () => {
    const storefront = fresh();
    expect(storefront.update({ story: 'Hello' }, NOW).ok).toBe(true);
    expect(storefront.update({ orderingMode: 'pay_online' }, LATER).ok).toBe(true);
    expect(storefront.props.story).toBe('Hello');
    expect(storefront.update({ story: null }, LATER).ok).toBe(true);
    expect(storefront.props.story).toBeNull();
    expect(storefront.props.orderingMode).toBe('pay_online');
  });

  it('refuses invalid settings and leaves the state untouched', () => {
    const storefront = fresh();
    expectInvalid(storefront.update({ galleryFileIds: [asId<'FileId'>('not-an-id')] }, NOW));
    expectInvalid(storefront.update({ social: { instagram: 'http://insecure.example' } }, NOW));
    expectInvalid(
      storefront.update({ contact: { ...storefront.props.contact, phone: '12' } }, NOW),
    );
    expectInvalid(
      storefront.update({ hours: { mon: [{ open: '10:00', close: '10:00' }] } }, NOW),
      'MARKETPLACE_INVALID_HOURS',
    );
    expectInvalid(storefront.update({ story: 'x'.repeat(4001) }, NOW));
    expectInvalid(storefront.update({ serviceAreas: [{ kind: 'pincode', value: '01234' }] }, NOW));
    expect(storefront.props.galleryFileIds).toEqual([]);
    expect(storefront.props.updatedAt).toEqual(NOW);
  });

  it('checks delivery: non-negative, one currency, a fulfilment method and service areas', () => {
    const storefront = fresh();
    const base = defaultDelivery();
    expectInvalid(
      storefront.update({ delivery: { ...base, deliveryFee: Money.of(-1, 'INR') } }, NOW),
    );
    expectInvalid(
      storefront.update({ delivery: { ...base, minimumOrder: Money.of(100, 'USD') } }, NOW),
    );
    expectInvalid(storefront.update({ delivery: { ...base, pickup: false } }, NOW));
    expectInvalid(storefront.update({ delivery: { ...base, homeDelivery: true } }, NOW));
    expectInvalid(storefront.update({ delivery: { ...base, estimatedMinutes: 0 } }, NOW));
    const ok = storefront.update(
      {
        delivery: {
          ...base,
          homeDelivery: true,
          deliveryFee: Money.of(4000, 'INR'),
          freeDeliveryAbove: Money.of(50000, 'INR'),
          estimatedMinutes: 45,
        },
        serviceAreas: [
          { kind: 'pincode', value: '411001' },
          { kind: 'city', value: '  Pune ' },
          { kind: 'city', value: 'pune' },
        ],
      },
      NOW,
    );
    expect(ok.ok).toBe(true);
    expect(storefront.props.serviceAreas).toEqual([
      { kind: 'pincode', value: '411001' },
      { kind: 'city', value: 'Pune' },
    ]);
  });

  it('rehydrates stored props as they are', () => {
    const stored = { ...fresh().props, version: 7 };
    expect(Storefront.rehydrate(stored).version).toBe(7);
  });
});
