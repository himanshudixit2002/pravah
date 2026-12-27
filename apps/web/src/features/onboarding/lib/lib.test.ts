import { defaultPlans, toPlanDto } from '@pravah/billing-plans';
import { describe, expect, it } from 'vitest';
import { BRAND_SWATCHES, isHexColor, readableTextOn, relativeLuminance } from './color';
import {
  INDIA_CENTER,
  directionOfKey,
  nudge,
  roundCoordinate,
  toCoordinates,
  toPoint,
  viewportAround,
} from './map';
import {
  HOURS_PRESETS,
  copyMondayToAll,
  isValidRange,
  toOpeningHours,
  toWeeklyHours,
} from './opening-hours';
import {
  canTrial,
  comparisonRows,
  featureMessageKey,
  isFree,
  sortPlans,
  trialOffer,
} from './plans';
import { slugFormatStatus, suggestSlug } from './slug';
import {
  isRequiredStep,
  nextStepKey,
  previousStepKey,
  requiredRemaining,
  resumeStepKey,
  stepStates,
} from './steps';
import { isGstin, isPan, normalizeTaxId, panOfGstin, stateCodeOfGstin } from './tax-ids';
import { categoriesForType, isBusinessType, isCategoryOf } from './taxonomy';
import { stepHref } from './view';

const PLANS = defaultPlans().map(toPlanDto);

describe('plans', () => {
  it('sorts the default plans Starter, Growth, Pro and knows the free one', () => {
    expect(sortPlans([...PLANS].reverse()).map((plan) => plan.code)).toEqual([
      'starter',
      'growth',
      'pro',
    ]);
    expect(PLANS.filter(isFree).map((plan) => plan.code)).toEqual(['starter']);
  });

  it('offers the Pro trial for lower plans only', () => {
    const offer = trialOffer(PLANS);
    expect(offer).toEqual({ planCode: 'pro', planName: 'Pro', days: 14 });
    expect(canTrial(PLANS, 'starter', offer)).toBe(true);
    expect(canTrial(PLANS, 'growth', offer)).toBe(true);
    expect(canTrial(PLANS, 'pro', offer)).toBe(false);
    expect(canTrial(PLANS, 'starter', null)).toBe(false);
  });

  it('builds the comparison table: limits first (null is unlimited), then features', () => {
    const rows = comparisonRows(PLANS);
    expect(rows[0]).toEqual({ kind: 'limit', key: 'locations', values: [1, 3, null] });
    const pos = rows.find((row) => row.key === 'pos');
    expect(pos).toEqual({ kind: 'feature', key: 'pos', values: [false, true, true] });
    expect(
      rows.filter((row) => row.kind === 'feature').every((row) => row.values.length === 3),
    ).toBe(true);
  });

  it('turns dotted feature keys into catalog keys', () => {
    expect(featureMessageKey('accounting.basic')).toBe('accounting_basic');
    expect(featureMessageKey('pos')).toBe('pos');
  });
});

describe('steps', () => {
  const checklist = (done: readonly string[]) => ({
    steps: ['business_type', 'profile', 'branding', 'address', 'first_invoice'].map((key) => ({
      key,
      completedAt: done.includes(key) ? '2026-10-26T10:00:00.000Z' : null,
    })),
  });

  it('walks the wizard in order', () => {
    expect(nextStepKey('profile')).toBe('branding');
    expect(previousStepKey('branding')).toBe('profile');
    expect(previousStepKey('plan')).toBeNull();
    expect(nextStepKey('finish')).toBeNull();
  });

  it('marks the organizations required steps', () => {
    expect((['business_type', 'profile', 'address'] as const).every(isRequiredStep)).toBe(true);
    expect(isRequiredStep('branding')).toBe(false);
  });

  it('derives every step state from the checklist', () => {
    const states = stepStates({
      checklist: checklist(['business_type', 'profile']),
      sampleDataLoaded: true,
    });
    const status = Object.fromEntries(states.map((s) => [s.key, s.status]));
    expect(status).toMatchObject({
      plan: 'done',
      business_type: 'done',
      branding: 'todo',
      payout_details: 'later',
      first_invoice: 'later',
      sample_data: 'done',
      finish: 'todo',
    });
    expect(requiredRemaining(states)).toEqual(['address']);
  });

  it('resumes on the first open required step, then optional form steps, then finish', () => {
    expect(resumeStepKey(stepStates({ checklist: null, sampleDataLoaded: false }), 'setup')).toBe(
      'plan',
    );
    const created = stepStates({
      checklist: checklist(['business_type', 'profile']),
      sampleDataLoaded: false,
    });
    expect(resumeStepKey(created, 'organization')).toBe('address');
    const activated = stepStates({
      checklist: checklist(['business_type', 'profile', 'address']),
      sampleDataLoaded: false,
    });
    expect(resumeStepKey(activated, 'organization')).toBe('branding');
    const everything = stepStates({
      checklist: {
        steps: [
          'business_type',
          'profile',
          'branding',
          'tax_details',
          'address',
          'opening_hours',
          'first_product',
        ].map((key) => ({ key, completedAt: '2026-10-26T10:00:00.000Z' })),
      },
      sampleDataLoaded: false,
    });
    expect(resumeStepKey(everything, 'organization')).toBe('finish');
  });

  it('builds step URLs with the organization once it exists', () => {
    expect(stepHref('plan', null)).toBe('/onboarding?step=plan');
    expect(stepHref('address', 'chai-point')).toBe('/onboarding?org=chai-point&step=address');
  });
});

describe('taxonomy and slugs', () => {
  it('knows the launch business types and their categories', () => {
    expect(isBusinessType('food_beverage')).toBe(true);
    expect(isBusinessType('farming')).toBe(false);
    expect(isCategoryOf('food_beverage', 'cafe')).toBe(true);
    expect(isCategoryOf('retail', 'cafe')).toBe(false);
    expect(categoriesForType('services', ['cafe', 'repairs', 'fitness'])).toEqual([
      'repairs',
      'fitness',
    ]);
  });

  it('suggests slugs from names and explains format problems', () => {
    expect(suggestSlug('Chai Point & Co.')).toBe('chai-point-co');
    expect(suggestSlug('Café Lumière')).toBe('cafe-lumiere');
    expect(slugFormatStatus('chai-point')).toBeNull();
    expect(slugFormatStatus('ab')).toBe('invalid');
    expect(slugFormatStatus('-chai')).toBe('invalid');
    expect(slugFormatStatus('admin')).toBe('reserved');
  });
});

describe('tax ids', () => {
  it('validates GSTIN format with a known state and reads state and PAN out of it', () => {
    expect(normalizeTaxId(' 27abcde1234f1z5 ')).toBe('27ABCDE1234F1Z5');
    expect(isGstin('27abcde1234f1z5')).toBe(true);
    expect(isGstin('99ABCDE1234F1Z5')).toBe(false);
    expect(isGstin('27ABCDE1234F1Y5')).toBe(false);
    expect(stateCodeOfGstin('27ABCDE1234F1Z5')).toBe('27');
    expect(panOfGstin('27ABCDE1234F1Z5')).toBe('ABCDE1234F');
    expect(panOfGstin('nonsense')).toBeNull();
  });

  it('validates PAN format', () => {
    expect(isPan('abcde1234f')).toBe(true);
    expect(isPan('ABCDE12345')).toBe(false);
  });
});

describe('map geometry', () => {
  const center = { latitude: 18.5204, longitude: 73.8567 };
  const size = { width: 320, height: 200 };
  const viewport = viewportAround(center);

  it('puts the centre in the middle and round-trips clicks to coordinates', () => {
    expect(toPoint(center, viewport, size)).toEqual({ x: 160, y: 100 });
    expect(toCoordinates({ x: 160, y: 100 }, viewport, size)).toEqual(center);
    const corner = toCoordinates({ x: 0, y: 0 }, viewport, size);
    expect(corner).toEqual({ latitude: 18.5304, longitude: 73.8467 });
  });

  it('nudges by about 55 m per key press and maps arrow keys', () => {
    expect(nudge(center, 'up')).toEqual({ latitude: 18.5209, longitude: 73.8567 });
    expect(nudge(center, 'left')).toEqual({ latitude: 18.5204, longitude: 73.8562 });
    expect(directionOfKey('ArrowDown')).toBe('down');
    expect(directionOfKey('Enter')).toBeNull();
  });

  it('clamps at the poles and keeps six decimals', () => {
    expect(nudge({ latitude: 90, longitude: 0 }, 'up').latitude).toBe(90);
    expect(roundCoordinate(18.52043219)).toBe(18.520432);
    expect(viewportAround(INDIA_CENTER).north).toBeCloseTo(20.6037, 4);
  });
});

describe('opening hours', () => {
  it('turns stored hours into the editor model and back', () => {
    const weekly = toWeeklyHours({
      weekly: {
        mon: [
          { open: '09:00', close: '13:00' },
          { open: '16:00', close: '21:00' },
        ],
      },
      holidays: ['2026-11-08'],
    });
    expect(weekly.mon).toEqual({
      open: true,
      ranges: [
        { open: '09:00', close: '13:00' },
        { open: '16:00', close: '21:00' },
      ],
    });
    expect(weekly.sun.open).toBe(false);
    expect(toOpeningHours(weekly, ['2026-11-08'])).toEqual({
      weekly: {
        mon: [
          { open: '09:00', close: '13:00' },
          { open: '16:00', close: '21:00' },
        ],
      },
      holidays: ['2026-11-08'],
    });
  });

  it('offers presets and copies Monday to every day', () => {
    expect(Object.keys(toOpeningHours(HOURS_PRESETS.weekdays, []).weekly)).toEqual([
      'mon',
      'tue',
      'wed',
      'thu',
      'fri',
      'sat',
    ]);
    const copied = copyMondayToAll(HOURS_PRESETS.weekdays);
    expect(copied.sun).toEqual(HOURS_PRESETS.weekdays.mon);
  });

  it('wants opening before closing on the same day', () => {
    expect(isValidRange({ open: '09:00', close: '21:00' })).toBe(true);
    expect(isValidRange({ open: '21:00', close: '02:00' })).toBe(false);
    expect(isValidRange({ open: '9:00', close: '21:00' })).toBe(false);
  });
});

describe('brand colours', () => {
  it('validates hex colours and picks readable text on them', () => {
    expect(BRAND_SWATCHES.every(isHexColor)).toBe(true);
    expect(isHexColor('#12345')).toBe(false);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1);
    expect(relativeLuminance('#000000')).toBe(0);
    expect(readableTextOn('#FFFFFF')).toBe('#1c1917');
    expect(readableTextOn('#1C1917')).toBe('#ffffff');
    expect(readableTextOn('#4F46E5')).toBe('#ffffff');
    // Mid-tones such as Pravah teal read better with dark text by WCAG contrast.
    expect(readableTextOn('#2A9684')).toBe('#1c1917');
  });
});
