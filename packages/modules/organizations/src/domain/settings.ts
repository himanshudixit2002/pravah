import { type OrganizationId } from '@pravah/kernel';

/** Document series the numbering service knows about (`app.next_document_number`). */
export const DOCUMENT_SERIES_KEYS = [
  'invoice',
  'quotation',
  'sales_order',
  'credit_note',
  'challan',
  'proforma',
  'receipt',
  'purchase_order',
  'bill',
  'expense',
  'journal',
] as const;
export type DocumentSeriesKey = (typeof DOCUMENT_SERIES_KEYS)[number];

export interface SeriesFormat {
  readonly prefix: string;
  readonly padding: number;
  readonly resetYearly: boolean;
}

export type DocumentSeriesSettings = Readonly<Record<DocumentSeriesKey, SeriesFormat>>;

export interface FiscalSettings {
  /** 1-12; India defaults to April. */
  readonly startMonth: number;
}

export const TAX_ROUNDING_MODES = ['line', 'invoice'] as const;
export type TaxRoundingMode = (typeof TAX_ROUNDING_MODES)[number];

export interface TaxSettings {
  readonly gstin: string | null;
  readonly pan: string | null;
  readonly stateCode: string | null;
  readonly compositionScheme: boolean;
  readonly roundingMode: TaxRoundingMode;
}

export interface LocaleSettings {
  readonly currency: string;
  readonly locale: string;
  readonly timezone: string;
  readonly dateFormat: string;
}

export interface PaymentTermsSettings {
  readonly defaultDueDays: number;
  /** Late fee as basis points of the outstanding amount per month; `null` disables late fees. */
  readonly lateFeeBasisPoints: number | null;
  readonly notes: string | null;
}

export const DELIVERY_MODES = ['enquiry', 'pay_at_store', 'pay_on_delivery', 'pay_online'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export interface DeliverySettings {
  readonly mode: DeliveryMode;
  readonly serviceAreas: readonly string[];
  readonly deliveryFeeMinor: number;
  readonly minimumOrderMinor: number;
  readonly currency: string;
}

export interface TemplateSettings {
  readonly invoiceTemplateKey: string;
  readonly showLogo: boolean;
  readonly footerNote: string | null;
  readonly termsAndConditions: string | null;
  readonly signatureFileId: string | null;
}

export interface NotificationChannels {
  readonly email: boolean;
  readonly sms: boolean;
  readonly push: boolean;
  readonly whatsapp: boolean;
}

export const DIGEST_FREQUENCIES = ['none', 'daily', 'weekly'] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export interface NotificationPrefs {
  readonly channels: NotificationChannels;
  readonly digest: DigestFrequency;
  readonly lowStockAlerts: boolean;
  readonly dailySummary: boolean;
  readonly newOrderAlerts: boolean;
}

export interface SettingsSections {
  readonly documentSeries: DocumentSeriesSettings;
  readonly fiscal: FiscalSettings;
  readonly tax: TaxSettings;
  readonly locale: LocaleSettings;
  readonly paymentTerms: PaymentTermsSettings;
  readonly delivery: DeliverySettings;
  readonly templates: TemplateSettings;
  readonly notificationPrefs: NotificationPrefs;
}

export type SettingsSection = keyof SettingsSections;
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  'documentSeries',
  'fiscal',
  'tax',
  'locale',
  'paymentTerms',
  'delivery',
  'templates',
  'notificationPrefs',
];

/** jsonb column name per section. */
export const SETTINGS_COLUMNS: Readonly<Record<SettingsSection, string>> = {
  documentSeries: 'document_series',
  fiscal: 'fiscal',
  tax: 'tax',
  locale: 'locale',
  paymentTerms: 'payment_terms',
  delivery: 'delivery',
  templates: 'templates',
  notificationPrefs: 'notification_prefs',
};

export function isSettingsSection(value: string): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

const DEFAULT_PREFIXES: Readonly<Record<DocumentSeriesKey, string>> = {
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
};

export function defaultDocumentSeries(): DocumentSeriesSettings {
  const out = {} as Record<DocumentSeriesKey, SeriesFormat>;
  for (const key of DOCUMENT_SERIES_KEYS) {
    out[key] = { prefix: DEFAULT_PREFIXES[key], padding: 4, resetYearly: true };
  }
  return out;
}

export interface SettingsDefaultsInput {
  readonly timezone?: string;
  readonly stateCode?: string | null;
  readonly currency?: string;
  readonly locale?: string;
}

export function defaultSections(input: SettingsDefaultsInput = {}): SettingsSections {
  const currency = input.currency ?? 'INR';
  return {
    documentSeries: defaultDocumentSeries(),
    fiscal: { startMonth: 4 },
    tax: {
      gstin: null,
      pan: null,
      stateCode: input.stateCode ?? null,
      compositionScheme: false,
      roundingMode: 'invoice',
    },
    locale: {
      currency,
      locale: input.locale ?? 'en-IN',
      timezone: input.timezone ?? 'Asia/Kolkata',
      dateFormat: 'dd/MM/yyyy',
    },
    paymentTerms: { defaultDueDays: 30, lateFeeBasisPoints: null, notes: null },
    delivery: {
      mode: 'enquiry',
      serviceAreas: [],
      deliveryFeeMinor: 0,
      minimumOrderMinor: 0,
      currency,
    },
    templates: {
      invoiceTemplateKey: 'classic',
      showLogo: true,
      footerNote: null,
      termsAndConditions: null,
      signatureFileId: null,
    },
    notificationPrefs: {
      channels: { email: true, sms: false, push: true, whatsapp: false },
      digest: 'daily',
      lowStockAlerts: true,
      dailySummary: true,
      newOrderAlerts: true,
    },
  };
}

export interface OrganizationSettingsProps extends SettingsSections {
  readonly organizationId: OrganizationId;
  readonly sampleDataLoadedAt: Date | null;
  /** 0 until the first row is persisted; optimistic concurrency token afterwards. */
  readonly version: number;
}

/** Immutable value object; `withSection` returns a new instance. */
export class OrganizationSettings {
  private constructor(readonly props: OrganizationSettingsProps) {}

  static defaults(
    organizationId: OrganizationId,
    input: SettingsDefaultsInput = {},
  ): OrganizationSettings {
    return new OrganizationSettings({
      organizationId,
      ...defaultSections(input),
      sampleDataLoadedAt: null,
      version: 0,
    });
  }

  static rehydrate(props: OrganizationSettingsProps): OrganizationSettings {
    return new OrganizationSettings(props);
  }

  get version(): number {
    return this.props.version;
  }

  get sampleDataLoaded(): boolean {
    return this.props.sampleDataLoadedAt !== null;
  }

  section<S extends SettingsSection>(section: S): SettingsSections[S] {
    return this.props[section];
  }

  withSection<S extends SettingsSection>(
    section: S,
    value: SettingsSections[S],
    version = this.props.version,
  ): OrganizationSettings {
    return new OrganizationSettings({ ...this.props, [section]: value, version });
  }

  withSampleDataLoaded(at: Date, version = this.props.version): OrganizationSettings {
    return new OrganizationSettings({ ...this.props, sampleDataLoadedAt: at, version });
  }

  sections(): SettingsSections {
    const { organizationId: _o, sampleDataLoadedAt: _s, version: _v, ...sections } = this.props;
    return sections;
  }
}
