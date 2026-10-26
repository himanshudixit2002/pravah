import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GLOBAL_SETTINGS,
  PUBLIC_SETTING_FIELDS,
  SETTING_DEFINITIONS,
  SETTING_FIELDS,
  definitionOfField,
  definitionOfKey,
  fixedFeeOf,
} from './settings';
import { optionalNote, requireReason } from './validation';

describe('global settings registry', () => {
  it('defines every field once with a snake_case storage key', () => {
    expect(SETTING_FIELDS).toEqual(Object.keys(DEFAULT_GLOBAL_SETTINGS));
    expect(new Set(SETTING_DEFINITIONS.map((d) => d.key)).size).toBe(SETTING_DEFINITIONS.length);
    for (const d of SETTING_DEFINITIONS) expect(d.key).toMatch(/^[a-z][a-z0-9_]{1,63}$/);
    expect(definitionOfField('fees').key).toBe('fees');
    expect(definitionOfKey('default_trial_days')?.field).toBe('defaultTrialDays');
    expect(definitionOfKey('nope')).toBeUndefined();
  });

  it('keeps fees and the report rate limit private', () => {
    expect(PUBLIC_SETTING_FIELDS).toEqual([
      'supportEmail',
      'supportPhone',
      'defaultTrialDays',
      'maintenance',
    ]);
  });

  it('holds the fixed fee as integer minor units', () => {
    const fee = fixedFeeOf({
      ...DEFAULT_GLOBAL_SETTINGS.fees,
      fixedFee: { amount: '250', currency: 'INR' },
    });
    expect(fee.amount).toBe(250n);
    expect(fee.currency.code).toBe('INR');
  });
});

describe('reasons and notes', () => {
  it('trims and bounds reasons', () => {
    expect(requireReason('  Valid reason ')).toEqual({ ok: true, value: 'Valid reason' });
    expect(requireReason(null).ok).toBe(false);
    const long = requireReason('r'.repeat(501));
    expect(long.ok || long.error.code).toBe('VALIDATION_FAILED');
  });

  it('turns empty notes into null', () => {
    expect(optionalNote('  ')).toEqual({ ok: true, value: null });
    expect(optionalNote(undefined)).toEqual({ ok: true, value: null });
    expect(optionalNote(' ok ')).toEqual({ ok: true, value: 'ok' });
    expect(optionalNote('n'.repeat(501)).ok).toBe(false);
  });
});
