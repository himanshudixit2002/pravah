import { Money, asId } from '@pravah/kernel';
import {
  buildDirectoryEntry,
  NO_PLAN_FLAGS,
  type BusinessProfile,
  type DirectoryEntry,
  type DirectoryInputs,
  type ProfileBranch,
} from '../directory-entry';
import { type LiveOffer } from '../live-offer';
import { type PublishedProductSnapshot } from '../public-product';
import { EMPTY_RATING } from '../rating';
import { type FileId } from '../types';

/*
 * Deterministic builders shared by this package's tests (domain, application and infrastructure).
 * Not part of the public API.
 */

export const FIXTURE_NOW = new Date('2026-10-26T09:00:00.000Z');
export const ORG_A = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const ORG_B = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
export const FILE_1: FileId = asId<'FileId'>('40000000-0000-4000-8000-000000000001');
export const FILE_2: FileId = asId<'FileId'>('40000000-0000-4000-8000-000000000002');

/** Pune Camp, roughly. */
export const PUNE = { latitude: 18.5196, longitude: 73.8553 };
export const MUMBAI = { latitude: 19.076, longitude: 72.8777 };

export function aBranch(overrides: Partial<ProfileBranch> = {}): ProfileBranch {
  return {
    id: 'b0000000-0000-4000-8000-000000000001',
    name: 'Main',
    isDefault: true,
    isActive: true,
    address: {
      line1: 'MG Road',
      line2: null,
      city: 'Pune',
      state: 'Maharashtra',
      stateCode: '27',
      postalCode: '411001',
      country: 'IN',
    },
    latitude: PUNE.latitude,
    longitude: PUNE.longitude,
    phone: '+912012345678',
    weeklyHours: { mon: [{ open: '09:00', close: '21:00' }] },
    holidays: [],
    ...overrides,
  };
}

export function aProfile(overrides: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    organizationId: ORG_A,
    slug: 'chai-point',
    displayName: 'Chai Point',
    story: 'Masala chai since 1998',
    status: 'active',
    isDeleted: false,
    categoryKeys: ['cafe', 'food_beverage'],
    logoFileId: FILE_1,
    brandColor: '#aa5500',
    timezone: 'Asia/Kolkata',
    stateCode: '27',
    contact: {
      phone: '+919876543210',
      whatsapp: null,
      email: 'hello@chaipoint.in',
      website: null,
      socialLinks: { instagram: 'https://instagram.com/chaipoint', tiktok: 'https://t.example' },
    },
    verified: false,
    joinedAt: new Date('2026-01-15T00:00:00.000Z'),
    updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    branches: [aBranch()],
    ...overrides,
  };
}

export function anEntry(
  profile: Partial<BusinessProfile> = {},
  inputs: Partial<Omit<DirectoryInputs, 'profile'>> = {},
): DirectoryEntry {
  return buildDirectoryEntry({
    profile: aProfile(profile),
    storefront: null,
    rating: EMPTY_RATING,
    followerCount: 0,
    hasLiveOffers: false,
    isFeatured: false,
    plan: NO_PLAN_FLAGS,
    alreadyVerified: false,
    now: FIXTURE_NOW,
    ...inputs,
  });
}

export function aSnapshot(
  overrides: Partial<PublishedProductSnapshot> = {},
): PublishedProductSnapshot {
  return {
    productId: asId<'ProductId'>('30000000-0000-4000-8000-000000000001'),
    organizationId: ORG_A,
    isPublished: true,
    isFeatured: false,
    slug: 'masala-chai',
    name: 'Masala Chai',
    description: 'Strong, sweet and spiced',
    productType: 'product',
    unit: 'pcs',
    tags: ['tea'],
    categoryKey: 'cafe',
    primaryImageFileId: FILE_1,
    imageFileIds: [FILE_1, FILE_2],
    collectionIds: [],
    variants: [
      {
        id: 'e0000000-0000-4000-8000-000000000001',
        name: null,
        options: {},
        price: Money.of(2000, 'INR'),
        mrp: Money.of(2500, 'INR'),
        isDefault: true,
      },
    ],
    publishedAt: new Date('2026-10-01T00:00:00.000Z'),
    ...overrides,
  };
}

export function anOffer(overrides: Partial<LiveOffer> = {}): LiveOffer {
  return {
    campaignId: asId<'CampaignId'>('90000000-0000-4000-8000-000000000001'),
    organizationId: ORG_A,
    title: 'Spend ₹500, win a hamper',
    summary: 'Tiered spend',
    type: 'tiered_spend',
    startsAt: new Date('2026-10-20T00:00:00.000Z'),
    endsAt: new Date('2026-11-20T00:00:00.000Z'),
    isActive: true,
    endReason: null,
    recentGrants: 0,
    updatedAt: FIXTURE_NOW,
    ...overrides,
  };
}
