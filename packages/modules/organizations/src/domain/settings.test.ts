import { asId, type OrganizationId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ONBOARDING_STEPS, OnboardingChecklist, REQUIRED_ONBOARDING_STEP_KEYS } from './onboarding';
import {
  DOCUMENT_SERIES_KEYS,
  OrganizationSettings,
  SETTINGS_SECTIONS,
  defaultSections,
  isSettingsSection,
} from './settings';
import {
  validateDelivery,
  validateDocumentSeries,
  validateFiscal,
  validateLocale,
  validateNotificationPrefs,
  validatePaymentTerms,
  validateSection,
  validateTax,
  validateTemplates,
} from './settings-validation';
import { SERIES_PREFIX_PATTERN } from './validation';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;

describe('OrganizationSettings defaults', () => {
  it('uses the document series prefixes from the brief', () => {
    const series = defaultSections().documentSeries;
    expect(Object.fromEntries(DOCUMENT_SERIES_KEYS.map((k) => [k, series[k].prefix]))).toEqual({
      invoice: 'INV',
      quotation: 'QTN',
      sales_order: 'SO',
      credit_note: 'CN',
      challan: 'DC',
      proforma: 'PI',
      receipt: 'RCP',
      purchase_order: 'PO',
      bill: 'BILL',
      expense: 'EXP',
      journal: 'JV',
    });
    expect(series.invoice).toEqual({ prefix: 'INV', padding: 4, resetYearly: true });
  });

  it('builds a value object with version 0 and immutable section updates', () => {
    const s = OrganizationSettings.defaults(ORG, {
      timezone: 'Asia/Dubai',
      stateCode: '27',
      currency: 'AED',
    });
    expect(s.version).toBe(0);
    expect(s.section('locale').timezone).toBe('Asia/Dubai');
    expect(s.section('tax').stateCode).toBe('27');
    expect(s.section('delivery').currency).toBe('AED');
    expect(s.sampleDataLoaded).toBe(false);
    expect(Object.keys(s.sections()).sort()).toEqual([...SETTINGS_SECTIONS].sort());
    const next = s
      .withSection('fiscal', { startMonth: 1 }, 3)
      .withSampleDataLoaded(new Date('2026-01-01T00:00:00Z'));
    expect(next.section('fiscal').startMonth).toBe(1);
    expect(next.version).toBe(3);
    expect(next.sampleDataLoaded).toBe(true);
    expect(s.section('fiscal').startMonth).toBe(4);
    expect(isSettingsSection('tax')).toBe(true);
    expect(isSettingsSection('nope')).toBe(false);
    expect(OrganizationSettings.rehydrate(next.props).props).toEqual(next.props);
  });
});

describe('section validators', () => {
  const base = defaultSections();

  it('document series: uppercase prefixes, padding range, unique prefixes', () => {
    const r = validateDocumentSeries({
      ...base.documentSeries,
      invoice: { prefix: ' inv/26 ', padding: 6, resetYearly: false },
    });
    expect(r.ok && r.value.invoice).toEqual({ prefix: 'INV/26', padding: 6, resetYearly: false });
    expect(
      validateDocumentSeries({
        ...base.documentSeries,
        invoice: { prefix: 'INV', padding: 0, resetYearly: true },
      }).ok,
    ).toBe(false);
    expect(
      validateDocumentSeries({
        ...base.documentSeries,
        invoice: { prefix: 'INV', padding: 9, resetYearly: true },
      }).ok,
    ).toBe(false);
    expect(
      validateDocumentSeries({
        ...base.documentSeries,
        invoice: { prefix: 'bad prefix', padding: 4, resetYearly: true },
      }).ok,
    ).toBe(false);
    expect(
      validateDocumentSeries({
        ...base.documentSeries,
        quotation: { prefix: 'INV', padding: 4, resetYearly: true },
      }).ok,
    ).toBe(false);
    const missing = { ...base.documentSeries } as Record<string, unknown>;
    delete missing.journal;
    expect(validateDocumentSeries(missing as never).ok).toBe(false);
  });

  it('property: distinct well-formed prefixes with padding 1..8 round-trip', () => {
    const n = DOCUMENT_SERIES_KEYS.length;
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.stringMatching(SERIES_PREFIX_PATTERN), { minLength: n, maxLength: n }),
        fc.array(fc.integer({ min: 1, max: 8 }), { minLength: n, maxLength: n }),
        (prefixes, paddings) => {
          const value = Object.fromEntries(
            DOCUMENT_SERIES_KEYS.map((k, i) => [
              k,
              { prefix: prefixes[i] ?? 'X', padding: paddings[i] ?? 4, resetYearly: i % 2 === 0 },
            ]),
          ) as typeof base.documentSeries;
          const r = validateDocumentSeries(value);
          return (
            r.ok &&
            DOCUMENT_SERIES_KEYS.every((k) => r.value[k].prefix === value[k].prefix.toUpperCase())
          );
        },
      ),
    );
  });

  it('fiscal, tax, locale', () => {
    expect(validateFiscal({ startMonth: 13 }).ok).toBe(false);
    expect(validateFiscal({ startMonth: 1 })).toEqual({ ok: true, value: { startMonth: 1 } });
    const tax = validateTax({
      ...base.tax,
      gstin: '27aapfu0939f1zv',
      pan: 'aapfu0939f',
      stateCode: null,
    });
    expect(tax.ok && tax.value).toMatchObject({
      gstin: '27AAPFU0939F1ZV',
      pan: 'AAPFU0939F',
      stateCode: '27',
    });
    expect(validateTax({ ...base.tax, gstin: '27AAPFU0939F1ZV', stateCode: '29' }).ok).toBe(false);
    expect(validateTax({ ...base.tax, gstin: 'x' }).ok).toBe(false);
    expect(validateTax({ ...base.tax, pan: 'x' }).ok).toBe(false);
    expect(validateTax({ ...base.tax, stateCode: 'x' }).ok).toBe(false);
    expect(validateTax({ ...base.tax, roundingMode: 'nope' as never }).ok).toBe(false);
    expect(validateLocale({ ...base.locale, currency: 'rupees' }).ok).toBe(false);
    expect(validateLocale({ ...base.locale, locale: 'EN' }).ok).toBe(false);
    expect(validateLocale({ ...base.locale, timezone: 'not a zone' }).ok).toBe(false);
    expect(validateLocale({ ...base.locale, dateFormat: 'dd.MM' }).ok).toBe(false);
    expect(validateLocale({ ...base.locale, locale: 'hi-IN', dateFormat: 'yyyy-MM-dd' }).ok).toBe(
      true,
    );
  });

  it('payment terms, delivery, templates, notification prefs', () => {
    expect(validatePaymentTerms({ ...base.paymentTerms, defaultDueDays: 400 }).ok).toBe(false);
    expect(validatePaymentTerms({ ...base.paymentTerms, lateFeeBasisPoints: 20_000 }).ok).toBe(
      false,
    );
    expect(validatePaymentTerms({ ...base.paymentTerms, notes: 'x'.repeat(1001) }).ok).toBe(false);
    expect(
      validatePaymentTerms({ defaultDueDays: 15, lateFeeBasisPoints: 150, notes: 'Net 15' }).ok,
    ).toBe(true);
    expect(validateDelivery({ ...base.delivery, mode: 'drone' as never }).ok).toBe(false);
    expect(validateDelivery({ ...base.delivery, currency: 'x' }).ok).toBe(false);
    expect(validateDelivery({ ...base.delivery, deliveryFeeMinor: -1 }).ok).toBe(false);
    expect(validateDelivery({ ...base.delivery, minimumOrderMinor: 1.5 }).ok).toBe(false);
    expect(
      validateDelivery({ ...base.delivery, serviceAreas: Array.from({ length: 51 }, () => 'a') })
        .ok,
    ).toBe(false);
    const delivery = validateDelivery({
      ...base.delivery,
      mode: 'pay_online',
      serviceAreas: [' 400053 ', '400053', ''],
    });
    expect(delivery.ok && delivery.value.serviceAreas).toEqual(['400053']);
    expect(validateTemplates({ ...base.templates, invoiceTemplateKey: 'Bad Key' }).ok).toBe(false);
    expect(validateTemplates({ ...base.templates, footerNote: 'x'.repeat(501) }).ok).toBe(false);
    expect(validateTemplates({ ...base.templates, termsAndConditions: 'x'.repeat(5001) }).ok).toBe(
      false,
    );
    expect(validateTemplates({ ...base.templates, footerNote: 'Thank you' }).ok).toBe(true);
    expect(
      validateNotificationPrefs({ ...base.notificationPrefs, digest: 'hourly' as never }).ok,
    ).toBe(false);
    expect(validateNotificationPrefs({ ...base.notificationPrefs, digest: 'weekly' }).ok).toBe(
      true,
    );
    for (const section of SETTINGS_SECTIONS)
      expect(validateSection(section, base[section] as never).ok).toBe(true);
  });
});

describe('OnboardingChecklist', () => {
  it('tracks progress and completes when every required step is done', () => {
    let checklist = OnboardingChecklist.fresh();
    expect(checklist.steps).toHaveLength(ONBOARDING_STEPS.length);
    expect(checklist.isComplete).toBe(false);
    expect(checklist.progress).toEqual({
      completed: 0,
      total: 10,
      percent: 0,
      requiredRemaining: [...REQUIRED_ONBOARDING_STEP_KEYS],
    });
    const at = new Date('2026-04-01T09:00:00Z');
    for (const key of REQUIRED_ONBOARDING_STEP_KEYS) {
      const r = checklist.complete(key, at, { via: 'test' });
      if (!r.ok) throw new Error('setup');
      checklist = r.value;
    }
    expect(checklist.isComplete).toBe(true);
    expect(checklist.progress.percent).toBe(30);
    expect(checklist.step('profile')?.data).toEqual({ via: 'test' });
    const again = checklist.complete('profile', new Date('2027-01-01T00:00:00Z'));
    expect(again.ok && again.value.step('profile')?.completedAt).toEqual(at);
    const unknown = checklist.complete('nope', at);
    expect(!unknown.ok && unknown.error.code).toBe('ORG_ONBOARDING_STEP_UNKNOWN');
    const rehydrated = OnboardingChecklist.rehydrate([
      { key: 'branding', completedAt: at, data: {} },
      { key: 'ghost', completedAt: at, data: {} },
    ]);
    expect(rehydrated.steps).toHaveLength(ONBOARDING_STEPS.length);
    expect(rehydrated.step('branding')?.completedAt).toEqual(at);
    expect(rehydrated.step('ghost')).toBeUndefined();
  });
});
