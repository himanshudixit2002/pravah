import { describe, expect, it } from 'vitest';
import { defaultSections } from '../../domain/settings';
import { mapSupabaseError, parseRow } from './client';
import {
  BranchRowSchema,
  OrganizationRowSchema,
  PublicProfileRowSchema,
  SettingsRowSchema,
  TimestampSchema,
  toBranchProps,
  toOrganizationProps,
  toOrganizationUpdate,
  toPublicProfile,
  toSettingsJson,
  toSettingsProps,
} from './rows';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

export const organizationRow = {
  id: ORG,
  slug: 'chai-point',
  display_name: 'Chai Point',
  legal_name: 'Chai Point Pvt Ltd',
  status: 'active',
  plan_code: 'starter',
  business_type: 'retail',
  category_keys: ['food'],
  story: null,
  gstin: null,
  pan: null,
  state_code: '27',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  locale: 'en-IN',
  fiscal_year_start_month: 4,
  logo_file_id: null,
  brand_color: null,
  contact: {},
  verified_at: null,
  owner_user_id: USER,
  closure_requested_at: null,
  version: 3,
  created_at: '2026-04-01T09:00:00.123456+00:00',
  updated_at: '2026-04-01 09:00:00+00',
  deleted_at: null,
  created_by: USER,
  updated_by: USER,
};

export const branchRow = {
  id: '44444444-4444-4444-8444-444444444444',
  organization_id: ORG,
  name: 'Main',
  code: 'MAIN',
  is_default: true,
  is_active: true,
  address: {},
  latitude: null,
  longitude: null,
  phone: null,
  email: null,
  opening_hours: {},
  gstin: null,
  version: 1,
  created_at: '2026-04-01T09:00:00+00:00',
  updated_at: '2026-04-01T09:00:00+00:00',
  deleted_at: null,
};

describe('row schemas', () => {
  it('parse Postgres timestamps leniently and reject nonsense', () => {
    expect(TimestampSchema.parse('2026-04-01T09:00:00.123456+00:00').toISOString()).toBe(
      '2026-04-01T09:00:00.123Z',
    );
    expect(TimestampSchema.parse('2026-04-01 09:00:00+00').getTime()).toBe(Date.UTC(2026, 3, 1, 9));
    expect(TimestampSchema.safeParse('yesterday').success).toBe(false);
  });

  it('map organization rows to props and back to the editable column set', () => {
    const parsed = parseRow(OrganizationRowSchema, organizationRow);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const props = toOrganizationProps(parsed.value);
    expect(props).toMatchObject({
      id: ORG,
      slug: 'chai-point',
      status: 'active',
      version: 3,
      ownerUserId: USER,
    });
    expect(props.contact).toEqual({
      phone: null,
      whatsapp: null,
      email: null,
      website: null,
      socialLinks: {},
    });
    expect(props.createdAt.toISOString()).toBe('2026-04-01T09:00:00.123Z');
    // `save` carries profile columns only; status, plan and verification move through the SQL
    // functions (org_set_verified, org_set_plan_code, onboarding and closure), see adapters.test.ts.
    const update = toOrganizationUpdate(props);
    expect(Object.keys(update)).not.toContain('status');
    expect(Object.keys(update)).not.toContain('verified_at');
    expect(Object.keys(update)).not.toContain('plan_code');
    expect(update.display_name).toBe('Chai Point');
    const bad = parseRow(OrganizationRowSchema, { ...organizationRow, status: 'weird' });
    expect(!bad.ok && bad.error.code).toBe('ROW_SHAPE_INVALID');
  });

  it('map branch and settings rows', () => {
    const branch = parseRow(BranchRowSchema, branchRow);
    expect(branch.ok && toBranchProps(branch.value).address.country).toBe('IN');
    expect(branch.ok && toBranchProps(branch.value).openingHours).toEqual({
      weekly: {},
      holidays: [],
    });
    const sections = defaultSections();
    const json = toSettingsJson(sections);
    expect(Object.keys(json).sort()).toEqual([
      'delivery',
      'document_series',
      'fiscal',
      'locale',
      'notification_prefs',
      'payment_terms',
      'tax',
      'templates',
    ]);
    const row = parseRow(SettingsRowSchema, {
      organization_id: ORG,
      ...json,
      sample_data_loaded_at: null,
      version: 1,
    });
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    const props = toSettingsProps(row.value);
    expect(props.documentSeries.invoice.prefix).toBe('INV');
    expect(props.version).toBe(1);
    expect(
      parseRow(SettingsRowSchema, {
        organization_id: ORG,
        ...json,
        fiscal: {},
        sample_data_loaded_at: null,
        version: 1,
      }).ok,
    ).toBe(false);
  });

  it('maps the public profile function output', () => {
    const row = parseRow(PublicProfileRowSchema, {
      id: ORG,
      slug: 'chai-point',
      display_name: 'Chai Point',
      story: null,
      business_type: 'retail',
      category_keys: [],
      logo_file_id: null,
      brand_color: null,
      contact: { phone: '+911234567890' },
      is_verified: true,
      timezone: 'Asia/Kolkata',
      delivery: defaultSections().delivery,
      branches: [
        {
          id: branchRow.id,
          name: 'Main',
          code: 'MAIN',
          address: {},
          latitude: null,
          longitude: null,
          phone: null,
          opening_hours: {},
        },
      ],
    });
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    const profile = toPublicProfile(row.value);
    expect(profile.isVerified).toBe(true);
    expect(profile.contact.phone).toBe('+911234567890');
    expect(profile.branches[0]?.code).toBe('MAIN');
  });
});

describe('mapSupabaseError', () => {
  it('parses the leading code convention and foundation-style codes', () => {
    expect(
      mapSupabaseError({ message: 'CONFLICT: settings version 3 does not match expected 2' }).code,
    ).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'ORG_LAST_OWNER_REQUIRED: demote' }).code).toBe(
      'ORG_LAST_OWNER_REQUIRED',
    );
    expect(mapSupabaseError({ message: 'INVITE_INVALID' }).code).toBe('INVITE_INVALID');
    expect(mapSupabaseError({ message: 'INVITE_NOT_FOR_USER' }).code).toBe('INVITE_NOT_FOR_USER');
    expect(
      mapSupabaseError({ message: 'FORBIDDEN: team.manage required', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'UNAUTHENTICATED', code: '28000' }).code).toBe(
      'UNAUTHENTICATED',
    );
    expect(mapSupabaseError({ message: 'ORG_UNKNOWN_PERMISSION: ghost.key' }).details).toEqual({
      detail: 'ghost.key',
    });
  });

  it('maps unique violations by constraint name and everything else to UNEXPECTED', () => {
    expect(
      mapSupabaseError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "organizations_slug_key"',
      }).code,
    ).toBe('ORG_SLUG_TAKEN');
    expect(
      mapSupabaseError({
        code: '23505',
        message: 'duplicate',
        details: 'Key (organization_id, code)=(x) violates branches_organization_id_code_key',
      }).code,
    ).toBe('ORG_BRANCH_CODE_TAKEN');
    expect(mapSupabaseError({ code: '23505', message: 'roles_organization_id_key_key' }).code).toBe(
      'ORG_ROLE_KEY_TAKEN',
    );
    expect(
      mapSupabaseError({
        code: '23505',
        message: 'organization_members_organization_id_user_id_key',
      }).code,
    ).toBe('ORG_MEMBER_ALREADY_EXISTS');
    expect(
      mapSupabaseError({ code: '23505', message: 'verification_requests_one_pending_idx' }).code,
    ).toBe('ORG_VERIFICATION_PENDING');
    expect(
      mapSupabaseError({ code: '23505', message: 'organization_closure_requests_one_pending_idx' })
        .code,
    ).toBe('ORG_CLOSURE_ALREADY_REQUESTED');
    expect(mapSupabaseError({ code: '23505', message: 'some_other_key' }).code).toBe('CONFLICT');
    expect(
      mapSupabaseError({
        code: '42501',
        message: 'permission denied for function org_complete_closure',
      }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ code: '28000', message: 'no auth' }).code).toBe('UNAUTHENTICATED');
    const unexpected = mapSupabaseError({ code: 'PGRST301', message: 'JWT expired' });
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toEqual({ message: 'JWT expired', code: 'PGRST301' });
    expect(mapSupabaseError({ message: 'lower case message' }).code).toBe('UNEXPECTED');
  });
});
