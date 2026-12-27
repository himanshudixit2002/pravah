import { type PublicProfileDto } from '@pravah/organizations';
import { describe, expect, it } from 'vitest';
import { toBusinessProfile } from './profile';

const branch = (overrides: Partial<PublicProfileDto['branches'][number]>): PublicProfileDto['branches'][number] => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'FC Road',
  code: 'MAIN',
  address: {
    line1: '12 FC Road',
    line2: null,
    city: 'Pune',
    state: 'Maharashtra',
    stateCode: '27',
    postalCode: '411004',
    country: 'IN',
  },
  latitude: 18.52,
  longitude: 73.84,
  phone: '+919876543210',
  openingHours: { weekly: { mon: [{ open: '08:00', close: '22:00' }], sun: [] }, holidays: ['2026-11-01'] },
  ...overrides,
});

const profile: PublicProfileDto = {
  id: '22222222-2222-4222-8222-222222222222',
  slug: 'chai-point',
  displayName: 'Chai Point',
  story: 'Since 1998.',
  businessType: 'cafe',
  categoryKeys: ['cafe'],
  logoFileId: null,
  brandColor: '#1c6057',
  contact: {
    phone: null,
    whatsapp: '+919876543211',
    email: 'hello@chaipoint.in',
    website: 'https://chaipoint.in',
    socialLinks: { instagram: 'https://instagram.com/chaipoint', myspace: 'https://myspace.com/x' },
  },
  isVerified: true,
  timezone: 'Asia/Kolkata',
  delivery: { mode: 'pay_on_delivery', serviceAreas: [], deliveryFeeMinor: 0, minimumOrderMinor: 0, currency: 'INR' },
  branches: [branch({}), branch({ id: '33333333-3333-4333-8333-333333333333', name: 'Baner', latitude: null, longitude: 73.7 })],
};

describe('business profile mapping', () => {
  const view = toBusinessProfile(profile, { src: 'https://cdn/logo.png', alt: 'Chai Point' });

  it('maps identity, verification and the resolved logo', () => {
    expect(view).toMatchObject({
      id: profile.id,
      slug: 'chai-point',
      name: 'Chai Point',
      story: 'Since 1998.',
      categories: ['cafe'],
      isVerified: true,
      timezone: 'Asia/Kolkata',
      logo: { src: 'https://cdn/logo.png', alt: 'Chai Point' },
    });
  });

  it('falls back to the main branch phone and keeps only known social platforms', () => {
    expect(view.contact).toMatchObject({ phone: '+919876543210', whatsapp: '+919876543211' });
    expect(view.social).toEqual({ instagram: 'https://instagram.com/chaipoint' });
  });

  it('maps the delivery mode onto the storefront ordering mode', () => {
    expect(view.orderingMode).toBe('pay_at_store_or_delivery');
    expect(toBusinessProfile({ ...profile, delivery: { ...profile.delivery, mode: 'pay_online' } }, null).orderingMode).toBe(
      'pay_online',
    );
  });

  it('lists branches with the default first and coordinates only when both are known', () => {
    expect(view.locations.map((location) => [location.name, location.isPrimary, location.location])).toEqual([
      ['FC Road', true, { latitude: 18.52, longitude: 73.84 }],
      ['Baner', false, null],
    ]);
  });

  it("takes hours and holidays from the main branch, skipping closed days", () => {
    expect(view.hours).toEqual({ mon: [{ open: '08:00', close: '22:00' }] });
    expect(view.holidays).toEqual(['2026-11-01']);
    expect(toBusinessProfile({ ...profile, branches: [] }, null)).toMatchObject({ hours: {}, holidays: [], locations: [] });
  });
});
