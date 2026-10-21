import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import {
  DELIVERY_MODES,
  DIGEST_FREQUENCIES,
  DOCUMENT_SERIES_KEYS,
  TAX_ROUNDING_MODES,
  type DeliverySettings,
  type DocumentSeriesKey,
  type FiscalSettings,
  type LocaleSettings,
  type NotificationPrefs,
  type PaymentTermsSettings,
  type SeriesFormat,
  type SettingsSection,
  type SettingsSections,
  type TaxSettings,
  type TemplateSettings,
} from './settings';
import {
  GSTIN_PATTERN,
  PAN_PATTERN,
  SERIES_PADDING_MAX,
  SERIES_PADDING_MIN,
  SERIES_PREFIX_PATTERN,
  STATE_CODE_PATTERN,
  invalid,
  isRecord,
  optionalPattern,
  requireIntegerInRange,
} from './validation';

/**
 * Pure (Zod-free) validators: the domain's own invariants for each settings section. The contracts
 * layer validates the structure of untrusted input first; these functions re-check the business rules
 * and normalise values (uppercase identifiers, trimmed prefixes).
 */
type SectionValidator<S extends SettingsSection> = (
  value: SettingsSections[S],
) => Result<SettingsSections[S], DomainError>;

export const validateDocumentSeries: SectionValidator<'documentSeries'> = (value) => {
  const out = {} as Record<DocumentSeriesKey, SeriesFormat>;
  for (const key of DOCUMENT_SERIES_KEYS) {
    const format: SeriesFormat | undefined = value[key];
    if (!isRecord(format)) return err(invalid(`documentSeries.${key}`, 'missing series'));
    const prefix = format.prefix.trim().toUpperCase();
    if (!SERIES_PREFIX_PATTERN.test(prefix)) {
      return err(invalid(`documentSeries.${key}.prefix`, 'use 1-10 letters, digits, / or -'));
    }
    const padding = requireIntegerInRange(
      `documentSeries.${key}.padding`,
      format.padding,
      SERIES_PADDING_MIN,
      SERIES_PADDING_MAX,
    );
    if (!padding.ok) return padding;
    out[key] = { prefix, padding: padding.value, resetYearly: format.resetYearly };
  }
  const prefixes = new Set(Object.values(out).map((f) => f.prefix));
  if (prefixes.size !== DOCUMENT_SERIES_KEYS.length) {
    return err(invalid('documentSeries', 'prefixes must be unique across series'));
  }
  return ok(out);
};

export const validateFiscal: SectionValidator<'fiscal'> = (value) => {
  const month = requireIntegerInRange('fiscal.startMonth', value.startMonth, 1, 12);
  return month.ok ? ok<FiscalSettings>({ startMonth: month.value }) : month;
};

// TODO(later-gstin-verification): syntactic checks here; the live GSTIN lookup is a later adapter.
export const validateTax: SectionValidator<'tax'> = (value) => {
  const gstin = optionalPattern('tax.gstin', value.gstin, GSTIN_PATTERN, 'invalid GSTIN');
  if (!gstin.ok) return gstin;
  const pan = optionalPattern('tax.pan', value.pan, PAN_PATTERN, 'invalid PAN');
  if (!pan.ok) return pan;
  const stateCode = optionalPattern(
    'tax.stateCode',
    value.stateCode,
    STATE_CODE_PATTERN,
    'two digits',
  );
  if (!stateCode.ok) return stateCode;
  if (!TAX_ROUNDING_MODES.includes(value.roundingMode)) {
    return err(invalid('tax.roundingMode', 'line or invoice'));
  }
  // A GSTIN starts with the state code; mismatches point at a typo.
  if (
    gstin.value !== null &&
    stateCode.value !== null &&
    !gstin.value.startsWith(stateCode.value)
  ) {
    return err(invalid('tax.stateCode', 'does not match the GSTIN state code'));
  }
  const taxSettings: TaxSettings = {
    gstin: gstin.value,
    pan: pan.value,
    stateCode: stateCode.value ?? (gstin.value === null ? null : gstin.value.slice(0, 2)),
    compositionScheme: value.compositionScheme,
    roundingMode: value.roundingMode,
  };
  return ok(taxSettings);
};

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/;
const TIMEZONE_PATTERN = /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/;
const DATE_FORMATS = ['dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd', 'MM/dd/yyyy', 'dd MMM yyyy'];

export const validateLocale: SectionValidator<'locale'> = (value) => {
  if (!CURRENCY_PATTERN.test(value.currency))
    return err(invalid('locale.currency', 'ISO 4217 code'));
  if (!LOCALE_PATTERN.test(value.locale))
    return err(invalid('locale.locale', 'BCP 47 tag like en-IN'));
  if (!TIMEZONE_PATTERN.test(value.timezone))
    return err(invalid('locale.timezone', 'IANA zone name'));
  if (!DATE_FORMATS.includes(value.dateFormat)) {
    return err(invalid('locale.dateFormat', `one of ${DATE_FORMATS.join(', ')}`));
  }
  const settings: LocaleSettings = { ...value };
  return ok(settings);
};

export const validatePaymentTerms: SectionValidator<'paymentTerms'> = (value) => {
  const due = requireIntegerInRange('paymentTerms.defaultDueDays', value.defaultDueDays, 0, 365);
  if (!due.ok) return due;
  if (value.lateFeeBasisPoints !== null) {
    const fee = requireIntegerInRange(
      'paymentTerms.lateFeeBasisPoints',
      value.lateFeeBasisPoints,
      0,
      10_000,
    );
    if (!fee.ok) return fee;
  }
  if (value.notes !== null && value.notes.length > 1000) {
    return err(invalid('paymentTerms.notes', 'at most 1000 characters'));
  }
  const settings: PaymentTermsSettings = { ...value, defaultDueDays: due.value };
  return ok(settings);
};

export const validateDelivery: SectionValidator<'delivery'> = (value) => {
  if (!DELIVERY_MODES.includes(value.mode)) return err(invalid('delivery.mode', 'unknown mode'));
  if (!CURRENCY_PATTERN.test(value.currency))
    return err(invalid('delivery.currency', 'ISO 4217 code'));
  const fee = requireIntegerInRange('delivery.deliveryFeeMinor', value.deliveryFeeMinor, 0, 1e9);
  if (!fee.ok) return fee;
  const min = requireIntegerInRange('delivery.minimumOrderMinor', value.minimumOrderMinor, 0, 1e12);
  if (!min.ok) return min;
  if (value.serviceAreas.length > 50)
    return err(invalid('delivery.serviceAreas', 'at most 50 areas'));
  const settings: DeliverySettings = {
    ...value,
    mode: value.mode,
    serviceAreas: [...new Set(value.serviceAreas.map((a) => a.trim()).filter((a) => a.length > 0))],
  };
  return ok(settings);
};

export const validateTemplates: SectionValidator<'templates'> = (value) => {
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(value.invoiceTemplateKey)) {
    return err(invalid('templates.invoiceTemplateKey', 'unknown template key'));
  }
  if (value.footerNote !== null && value.footerNote.length > 500) {
    return err(invalid('templates.footerNote', 'at most 500 characters'));
  }
  if (value.termsAndConditions !== null && value.termsAndConditions.length > 5000) {
    return err(invalid('templates.termsAndConditions', 'at most 5000 characters'));
  }
  const settings: TemplateSettings = { ...value };
  return ok(settings);
};

export const validateNotificationPrefs: SectionValidator<'notificationPrefs'> = (value) => {
  if (!DIGEST_FREQUENCIES.includes(value.digest)) {
    return err(invalid('notificationPrefs.digest', 'none, daily or weekly'));
  }
  const settings: NotificationPrefs = { ...value };
  return ok(settings);
};

const VALIDATORS: { readonly [S in SettingsSection]: SectionValidator<S> } = {
  documentSeries: validateDocumentSeries,
  fiscal: validateFiscal,
  tax: validateTax,
  locale: validateLocale,
  paymentTerms: validatePaymentTerms,
  delivery: validateDelivery,
  templates: validateTemplates,
  notificationPrefs: validateNotificationPrefs,
};

export function validateSection<S extends SettingsSection>(
  section: S,
  value: SettingsSections[S],
): Result<SettingsSections[S], DomainError> {
  return VALIDATORS[section](value);
}
