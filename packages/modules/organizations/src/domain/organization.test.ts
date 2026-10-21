import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Organization, validateCategoryKeys, type NewOrganization } from './organization';
import { Slug } from './slug';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const OWNER = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

function input(overrides: Partial<NewOrganization> = {}): NewOrganization {
  return {
    id: ORG,
    slug: Slug.unsafe('chai-point'),
    displayName: 'Chai Point',
    legalName: 'Chai Point Pvt Ltd',
    planCode: 'starter',
    businessType: 'retail',
    categoryKeys: ['food', 'food', ' beverages '],
    timezone: 'Asia/Kolkata',
    stateCode: '27',
    ownerUserId: OWNER,
    now: NOW,
    ...overrides,
  };
}

function create(overrides: Partial<NewOrganization> = {}): Organization {
  const r = Organization.create(input(overrides));
  if (!r.ok) throw new Error(r.error.toString());
  return r.value;
}

describe('Organization.create', () => {
  it('starts in onboarding with defaults and records OrganizationCreated', () => {
    const org = create();
    expect(org.status).toBe('onboarding');
    expect(org.props.categoryKeys).toEqual(['food', 'beverages']);
    expect(org.props.currency).toBe('INR');
    expect(org.props.fiscalYearStartMonth).toBe(4);
    expect(org.isVerified).toBe(false);
    expect(org.version).toBe(1);
    expect(org.pullEvents()).toEqual([
      {
        name: 'OrganizationCreated',
        payload: {
          organizationId: ORG,
          name: 'Chai Point',
          slug: 'chai-point',
          planCode: 'starter',
          ownerUserId: OWNER,
          categoryKeys: ['food', 'beverages'],
        },
      },
    ]);
    expect(org.pullEvents()).toEqual([]);
  });

  it('validates names, state code and categories', () => {
    expect(Organization.create(input({ displayName: 'A' })).ok).toBe(false);
    expect(Organization.create(input({ displayName: 'x'.repeat(121) })).ok).toBe(false);
    expect(Organization.create(input({ legalName: '   ' })).ok).toBe(false);
    expect(Organization.create(input({ stateCode: '7' })).ok).toBe(false);
    expect(Organization.create(input({ stateCode: null })).ok).toBe(true);
    const many = Array.from({ length: 11 }, (_, i) => `c${i}`);
    expect(Organization.create(input({ categoryKeys: many })).ok).toBe(false);
    expect(validateCategoryKeys(['a', '', 'a'])).toEqual({ ok: true, value: ['a'] });
  });
});

describe('Organization profile and settings sync', () => {
  it('updates the profile and merges contact details', () => {
    const org = create();
    expect(org.updateProfile({ story: 'We brew', contact: { phone: '+919876543210' } }).ok).toBe(
      true,
    );
    expect(
      org.updateProfile({
        contact: { email: 'hi@chai.in', socialLinks: { instagram: 'https://instagram.com/chai' } },
      }).ok,
    ).toBe(true);
    expect(org.props.contact).toEqual({
      phone: '+919876543210',
      whatsapp: null,
      email: 'hi@chai.in',
      website: null,
      socialLinks: { instagram: 'https://instagram.com/chai' },
    });
    const logo = '33333333-3333-4333-8333-333333333333';
    expect(org.updateProfile({ contact: { phone: null }, logoFileId: logo }).ok).toBe(true);
    expect(org.props.contact.phone).toBeNull();
    expect(org.props.logoFileId).toBe(logo);
    expect(
      org.updateProfile({
        brandColor: '#A1B2C3',
        displayName: ' New Name ',
        businessType: 'services',
      }).ok,
    ).toBe(true);
    expect(org.props.displayName).toBe('New Name');
    expect(org.props.brandColor).toBe('#A1B2C3');
    expect(org.props.story).toBe('We brew');
  });

  it('rejects invalid profile values', () => {
    const org = create();
    expect(org.updateProfile({ story: 'x'.repeat(2001) }).ok).toBe(false);
    expect(org.updateProfile({ brandColor: 'red' }).ok).toBe(false);
    expect(org.updateProfile({ displayName: 'A' }).ok).toBe(false);
    expect(org.updateProfile({ legalName: '' }).ok).toBe(false);
    expect(org.updateProfile({ businessType: 'x' }).ok).toBe(false);
    expect(org.updateProfile({ categoryKeys: ['x'.repeat(61)] }).ok).toBe(false);
    expect(org.props.story).toBeNull();
  });

  it('applies tax details, locale and fiscal year from settings', () => {
    const org = create();
    expect(
      org.applyTaxDetails({ gstin: '27aapfu0939f1zv', pan: 'aapfu0939f', stateCode: null }).ok,
    ).toBe(true);
    expect(org.props.gstin).toBe('27AAPFU0939F1ZV');
    expect(org.props.pan).toBe('AAPFU0939F');
    expect(org.applyTaxDetails({ gstin: 'bad', pan: null, stateCode: null }).ok).toBe(false);
    expect(org.applyTaxDetails({ gstin: null, pan: 'bad', stateCode: null }).ok).toBe(false);
    expect(org.applyTaxDetails({ gstin: null, pan: null, stateCode: 'x' }).ok).toBe(false);
    org.applyLocale({ currency: 'INR', locale: 'hi-IN', timezone: 'Asia/Kolkata' });
    org.applyFiscalYearStart(1);
    expect(org.props.locale).toBe('hi-IN');
    expect(org.props.fiscalYearStartMonth).toBe(1);
  });
});

describe('Organization lifecycle', () => {
  it('walks the status machine and refuses invalid moves', () => {
    const org = create();
    expect(org.suspend().ok).toBe(false);
    expect(org.activate().ok).toBe(true);
    expect(org.activate().ok).toBe(false);
    expect(org.suspend().ok).toBe(true);
    expect(org.reactivate().ok).toBe(true);
    org.markVerified(NOW);
    org.changePlan('growth');
    expect(org.isVerified).toBe(true);
    expect(org.props.planCode).toBe('growth');
    expect(org.close(NOW).ok).toBe(true);
    expect(org.isClosed).toBe(true);
    expect(org.props.closureRequestedAt).toEqual(NOW);
    expect(org.close(NOW).ok).toBe(false);
    const refused = org.updateProfile({ story: 'late' });
    expect(!refused.ok && refused.error.code).toBe('ORG_CLOSED');
    expect(Organization.rehydrate(org.props).props).toEqual(org.props);
  });
});
