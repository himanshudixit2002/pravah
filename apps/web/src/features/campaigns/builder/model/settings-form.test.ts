import { describe, expect, it } from 'vitest';
import { campaignFixture } from '@/features/rewards/model/test-fixtures';
import {
  CampaignSettingsFormSchema,
  settingsForNew,
  settingsFromCampaign,
  toSettingsInput,
  type CampaignSettingsForm,
} from './settings-form';
import { isoToZonedLocal, zoneOffsetMs, zonedLocalToIso } from './zoned-time';

const TEMPLATE = {
  key: 'festival' as const,
  name: 'Festival campaign',
  description: 'A festive voucher',
  rules: { v: 1, rules: [] },
  defaults: { stacking: 'exclusive' as const, priority: 50, perCustomerLimit: 2, durationDays: 10 },
};

function form(overrides: Partial<CampaignSettingsForm> = {}): CampaignSettingsForm {
  return {
    ...settingsForNew({ name: 'Diwali', template: null, now: '2026-10-26T10:15:00Z', timeZone: 'Asia/Kolkata' }),
    ...overrides,
  };
}

const errorsOf = (values: CampaignSettingsForm) => {
  const parsed = CampaignSettingsFormSchema.safeParse(values);
  return parsed.success ? [] : parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
};

describe('campaign time zones', () => {
  it('converts wall-clock times in the campaign zone to instants and back', () => {
    expect(zoneOffsetMs(Date.UTC(2026, 9, 26), 'Asia/Kolkata')).toBe(19_800_000);
    expect(zonedLocalToIso('2026-11-01T10:00', 'Asia/Kolkata')).toBe('2026-11-01T04:30:00.000Z');
    expect(isoToZonedLocal('2026-11-01T04:30:00.000Z', 'Asia/Kolkata')).toBe('2026-11-01T10:00');
    expect(zonedLocalToIso('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedLocalToIso('2026-12-01T09:00', 'America/New_York')).toBe('2026-12-01T14:00:00.000Z');
    expect(zonedLocalToIso('tomorrow', 'Asia/Kolkata')).toBeNull();
  });
});

describe('campaign settings form', () => {
  it('starts a new campaign at the next hour in the organization zone with template defaults', () => {
    const values = settingsForNew({
      name: 'Diwali dhamaka',
      template: TEMPLATE,
      now: '2026-10-26T10:15:00Z',
      timeZone: 'Asia/Kolkata',
    });
    expect(values).toMatchObject({
      name: 'Diwali dhamaka',
      startsAt: '2026-10-26T16:30',
      endsAt: '2026-11-05T16:30',
      stacking: 'exclusive',
      priority: '50',
      perCustomerLimit: '2',
      jurisdiction: 'IN',
      timezone: 'Asia/Kolkata',
    });
    expect(errorsOf(values)).toEqual([]);
  });

  it('keys every problem for the catalogs', () => {
    expect(
      errorsOf(
        form({
          name: 'D',
          jurisdiction: 'India',
          endsAt: '2026-10-01T10:00',
          hoursEnabled: true,
          hoursFrom: '10:00',
          hoursTo: '10:00',
          budget: '0',
          issuanceCap: '2.5',
          perDayLimit: '0',
          priority: '5000',
        }),
      ),
    ).toEqual([
      ['name', 'NAME_LENGTH'],
      ['jurisdiction', 'JURISDICTION_INVALID'],
      ['endsAt', 'END_BEFORE_START'],
      ['hoursTo', 'HOURS_EQUAL'],
      ['budget', 'BUDGET_POSITIVE'],
      ['issuanceCap', 'CAP_RANGE'],
      ['perDayLimit', 'CAP_RANGE'],
      ['priority', 'PRIORITY_RANGE'],
    ]);
  });

  it('builds the module input: instants, nulls for blanks, sorted days', () => {
    const rules = { v: 1, rules: [] };
    const input = toSettingsInput(
      form({
        description: '  ',
        terms: 'One voucher per bill.',
        endsAt: '2026-11-15T23:00',
        activeDays: [7, 6],
        hoursEnabled: true,
        hoursFrom: '18:00',
        hoursTo: '23:00',
        budget: '5000000',
        issuanceCap: '500',
        perCustomerLimit: '',
        priority: '-5',
      }),
      rules,
      'INR',
    );
    expect(input).toMatchObject({
      name: 'Diwali',
      description: null,
      terms: 'One voucher per bill.',
      schedule: {
        startsAt: '2026-10-26T11:00:00.000Z',
        endsAt: '2026-11-15T17:30:00.000Z',
        timezone: 'Asia/Kolkata',
        activeDays: [6, 7],
        activeHours: { from: '18:00', to: '23:00' },
      },
      budget: { amount: '5000000', currency: 'INR' },
      issuanceCap: 500,
      perCustomerLimit: null,
      perDayLimit: null,
      priority: -5,
      rules,
    });
  });

  it('round-trips an existing campaign through the form', () => {
    const campaign = campaignFixture({
      name: 'Monsoon',
      description: null,
      terms: 'T&C apply',
      jurisdiction: 'IN-MH',
      schedule: {
        startsAt: '2026-07-01T04:30:00.000Z',
        endsAt: null,
        timezone: 'Asia/Kolkata',
        activeDays: [1, 2],
        activeHours: null,
      },
      budget: null,
      issuanceCap: 100,
      perCustomerLimit: 1,
      perDayLimit: null,
      stacking: 'priority',
      priority: 3,
      accountingTreatment: 'promotional_expense',
      onRefund: 'flag',
      noPurchaseRoute: true,
    });
    const values = settingsFromCampaign(campaign);
    expect(values).toMatchObject({ startsAt: '2026-07-01T10:00', endsAt: '', issuanceCap: '100', priority: '3' });
    expect(toSettingsInput(values, null, 'INR')).toMatchObject({
      schedule: { startsAt: '2026-07-01T04:30:00.000Z', endsAt: null, activeHours: null },
      issuanceCap: 100,
      perCustomerLimit: 1,
      jurisdiction: 'IN-MH',
      noPurchaseRoute: true,
    });
  });
});
