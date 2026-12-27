import { describe, expect, it } from 'vitest';
import { notConnected, ready } from '../model/loaded';
import { type BusinessDetailView, type BusinessProfileView, type StorefrontView } from '../model/types';
import { storefrontModel } from './storefront-model';

const profile: BusinessProfileView = {
  id: 'org-1',
  slug: 'chai-point',
  name: 'Chai Point',
  story: 'Since 1998.',
  categories: ['cafe'],
  logo: { src: 'https://cdn/logo.png', alt: 'Chai Point' },
  isVerified: false,
  timezone: 'Asia/Kolkata',
  contact: { phone: '+919876543210', whatsapp: null, email: null, website: null, showCall: true, showWhatsapp: true, showDirections: true },
  social: { instagram: 'https://instagram.com/chaipoint' },
  orderingMode: 'enquiry',
  locations: [
    { id: 'b2', name: 'Baner', line1: null, line2: null, city: 'Pune', state: null, postalCode: null, location: null, phone: null, isPrimary: false },
    { id: 'b1', name: 'FC Road', line1: null, line2: null, city: 'Pune City', state: null, postalCode: null, location: null, phone: null, isPrimary: true },
  ],
  hours: { mon: [{ open: '08:00', close: '22:00' }] },
  holidays: [],
};

const business: BusinessDetailView = {
  id: 'org-1',
  slug: 'chai-point',
  name: 'Chai Point Café',
  tagline: 'Chai and snacks',
  categories: ['cafe'],
  primaryCategory: 'cafe',
  categoryName: { en: 'Café', hi: 'कैफ़े' },
  city: 'Pune',
  location: null,
  isVerified: true,
  rating: { average: 4.4, count: 52 },
  hasLiveOffers: true,
  isFeatured: false,
  isOpenNow: true,
  followerCount: 120,
  distanceKm: null,
  joinedAt: '2026-01-01T00:00:00Z',
  logo: null,
  cover: { src: 'https://cdn/cover.png', alt: 'cover' },
  themePreset: 'festive',
  orderingMode: 'pay_online',
  href: '/b/chai-point',
  contact: { phone: null, whatsapp: '+919876543211', email: null, website: null, showCall: false, showWhatsapp: true, showDirections: true },
  social: {},
  hours: { tue: [{ open: '09:00', close: '21:00' }] },
  todayHours: [],
  holidays: ['2026-11-01'],
  timezone: 'Asia/Kolkata',
  locations: [],
};

const showcase: StorefrontView = {
  business,
  hero: { title: null, subtitle: null, image: null, ctaLabel: null },
  story: null,
  gallery: [],
  delivery: {
    pickup: true,
    homeDelivery: false,
    deliveryFee: { amount: '0', currency: 'INR' },
    minimumOrder: { amount: '0', currency: 'INR' },
    freeDeliveryAbove: null,
    estimatedMinutes: null,
  },
  seo: { title: null, description: null, keywords: [] },
  ratingHistogram: [0, 0, 2, 10, 40],
  products: [],
  offers: [],
  announcements: [],
};

describe('storefront page model', () => {
  it('renders from the business profile alone while the marketplace is not connected', () => {
    const model = storefrontModel(profile, notConnected('marketplace'));
    expect(model).toMatchObject({
      name: 'Chai Point',
      story: 'Since 1998.',
      city: 'Pune City',
      themePreset: 'calm',
      orderingMode: 'enquiry',
      rating: null,
      isOpenNow: null,
      followerCount: null,
      cover: null,
    });
    expect(model.showcase.status).toBe('not-connected');
  });

  it('prefers what the business published on its storefront, falling back to the profile', () => {
    const model = storefrontModel(profile, ready(showcase));
    expect(model).toMatchObject({
      name: 'Chai Point Café',
      tagline: 'Chai and snacks',
      story: 'Since 1998.',
      logo: profile.logo,
      cover: business.cover,
      isVerified: true,
      rating: { average: 4.4, count: 52 },
      isOpenNow: true,
      themePreset: 'festive',
      orderingMode: 'pay_online',
      contact: business.contact,
      social: profile.social,
      locations: profile.locations,
      holidays: ['2026-11-01'],
    });
  });

  it('uses the hero image and subtitle over the card cover and tagline', () => {
    const hero = { title: 'Welcome', subtitle: 'Fresh every morning', image: { src: 'https://cdn/hero.png', alt: 'hero' }, ctaLabel: null };
    const model = storefrontModel(profile, ready({ ...showcase, hero, story: 'Our new story' }));
    expect(model.cover?.src).toBe('https://cdn/hero.png');
    expect(model.tagline).toBe('Fresh every morning');
    expect(model.story).toBe('Our new story');
  });
});
