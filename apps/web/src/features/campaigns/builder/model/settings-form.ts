import { z } from 'zod';
import {
  ACCOUNTING_TREATMENTS,
  ON_REFUND_POLICIES,
  STACKING_MODES,
  type CampaignDto,
  type CampaignSettingsInput,
  type TemplateDto,
} from '@/features/rewards/model/contracts';
import { isKnownTimeZone, isoToZonedLocal, zonedLocalToIso } from './zoned-time';

/**
 * The builder's settings tabs (schedule, limits, eligibility, stacking, terms) as a form. Numbers
 * the business may leave blank are strings here ('' = no limit); `toSettingsInput` turns the values
 * into the module's `CampaignSettingsInput`. Validation messages are catalog keys
 * (`dashboard.growth.validation`), never English.
 */
export const CAMPAIGN_LIMITS = {
  nameMin: 2,
  nameMax: 120,
  descriptionMax: 2000,
  termsMax: 10_000,
  capMax: 1_000_000_000,
  minPriority: -1000,
  maxPriority: 1000,
} as const;

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const JURISDICTION = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;
const WHOLE = /^\d+$/;

export const DEFAULT_JURISDICTION = 'IN';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** '' (no limit) or a whole number in range. */
function parseCap(value: string): number | null | 'invalid' {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (!WHOLE.test(trimmed)) return 'invalid';
  const n = Number(trimmed);
  return n >= 1 && n <= CAMPAIGN_LIMITS.capMax ? n : 'invalid';
}

function parsePriority(value: string): number | null {
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= CAMPAIGN_LIMITS.minPriority && n <= CAMPAIGN_LIMITS.maxPriority ? n : null;
}

export const CampaignSettingsFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(CAMPAIGN_LIMITS.nameMin, 'NAME_LENGTH')
      .max(CAMPAIGN_LIMITS.nameMax, 'NAME_LENGTH'),
    description: z.string().max(CAMPAIGN_LIMITS.descriptionMax, 'TEXT_TOO_LONG'),
    terms: z.string().max(CAMPAIGN_LIMITS.termsMax, 'TEXT_TOO_LONG'),
    jurisdiction: z.string().trim().regex(JURISDICTION, 'JURISDICTION_INVALID'),
    timezone: z.string().refine(isKnownTimeZone, 'TIMEZONE_INVALID'),
    startsAt: z.string().regex(LOCAL_DATE_TIME, 'START_REQUIRED'),
    endsAt: z.string(),
    activeDays: z.array(z.number().int().min(1).max(7)),
    hoursEnabled: z.boolean(),
    hoursFrom: z.string(),
    hoursTo: z.string(),
    budget: z.string().nullable(),
    issuanceCap: z.string(),
    perCustomerLimit: z.string(),
    perDayLimit: z.string(),
    branchIds: z.array(z.string()),
    productIds: z.array(z.string()),
    categoryIds: z.array(z.string()),
    segmentIds: z.array(z.string()),
    stacking: z.enum(STACKING_MODES),
    priority: z.string(),
    accountingTreatment: z.enum(ACCOUNTING_TREATMENTS),
    onRefund: z.enum(ON_REFUND_POLICIES),
    noPurchaseRoute: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.endsAt !== '') {
      if (!LOCAL_DATE_TIME.test(values.endsAt)) {
        ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'DATE_INVALID' });
      } else if (values.endsAt <= values.startsAt) {
        ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'END_BEFORE_START' });
      }
    }
    if (values.hoursEnabled) {
      if (!TIME.test(values.hoursFrom)) {
        ctx.addIssue({ code: 'custom', path: ['hoursFrom'], message: 'TIME_INVALID' });
      }
      if (!TIME.test(values.hoursTo)) {
        ctx.addIssue({ code: 'custom', path: ['hoursTo'], message: 'TIME_INVALID' });
      } else if (values.hoursFrom === values.hoursTo) {
        ctx.addIssue({ code: 'custom', path: ['hoursTo'], message: 'HOURS_EQUAL' });
      }
    }
    if (values.budget !== null && !(/^\d+$/.test(values.budget) && BigInt(values.budget) > 0n)) {
      ctx.addIssue({ code: 'custom', path: ['budget'], message: 'BUDGET_POSITIVE' });
    }
    for (const field of ['issuanceCap', 'perCustomerLimit', 'perDayLimit'] as const) {
      if (parseCap(values[field]) === 'invalid') {
        ctx.addIssue({ code: 'custom', path: [field], message: 'CAP_RANGE' });
      }
    }
    if (parsePriority(values.priority) === null) {
      ctx.addIssue({ code: 'custom', path: ['priority'], message: 'PRIORITY_RANGE' });
    }
  });

export type CampaignSettingsForm = z.input<typeof CampaignSettingsFormSchema>;

/** The form for an existing campaign, with times shown in the campaign's own zone. */
export function settingsFromCampaign(campaign: CampaignDto): CampaignSettingsForm {
  const zone = campaign.schedule.timezone;
  return {
    name: campaign.name,
    description: campaign.description ?? '',
    terms: campaign.terms ?? '',
    jurisdiction: campaign.jurisdiction,
    timezone: zone,
    startsAt: isoToZonedLocal(campaign.schedule.startsAt, zone),
    endsAt: campaign.schedule.endsAt ? isoToZonedLocal(campaign.schedule.endsAt, zone) : '',
    activeDays: [...campaign.schedule.activeDays],
    hoursEnabled: campaign.schedule.activeHours !== null,
    hoursFrom: campaign.schedule.activeHours?.from ?? '10:00',
    hoursTo: campaign.schedule.activeHours?.to ?? '21:00',
    budget: campaign.budget?.amount ?? null,
    issuanceCap: campaign.issuanceCap?.toString() ?? '',
    perCustomerLimit: campaign.perCustomerLimit?.toString() ?? '',
    perDayLimit: campaign.perDayLimit?.toString() ?? '',
    branchIds: [...campaign.eligibility.branchIds],
    productIds: [...campaign.eligibility.productIds],
    categoryIds: [...campaign.eligibility.categoryIds],
    segmentIds: [...campaign.eligibility.segmentIds],
    stacking: campaign.stacking,
    priority: String(campaign.priority),
    accountingTreatment: campaign.accountingTreatment,
    onRefund: campaign.onRefund,
    noPurchaseRoute: campaign.noPurchaseRoute,
  };
}

const DAY_MS = 86_400_000;

/**
 * The form for a new campaign: starts now (rounded up to the next hour) in the organization's zone,
 * with the template's stacking, priority, per-customer limit and suggested length when one is used.
 */
export function settingsForNew(input: {
  readonly name: string;
  readonly template: TemplateDto | null;
  readonly now: string;
  readonly timeZone: string;
}): CampaignSettingsForm {
  const zone = isKnownTimeZone(input.timeZone) ? input.timeZone : DEFAULT_TIMEZONE;
  const start = Math.ceil(new Date(input.now).getTime() / 3_600_000) * 3_600_000;
  const days = input.template?.defaults.durationDays ?? null;
  return {
    name: input.name,
    description: '',
    terms: '',
    jurisdiction: DEFAULT_JURISDICTION,
    timezone: zone,
    startsAt: isoToZonedLocal(new Date(start).toISOString(), zone),
    endsAt: days === null ? '' : isoToZonedLocal(new Date(start + days * DAY_MS).toISOString(), zone),
    activeDays: [],
    hoursEnabled: false,
    hoursFrom: '10:00',
    hoursTo: '21:00',
    budget: null,
    issuanceCap: '',
    perCustomerLimit: input.template?.defaults.perCustomerLimit?.toString() ?? '',
    perDayLimit: '',
    branchIds: [],
    productIds: [],
    categoryIds: [],
    segmentIds: [],
    stacking: input.template?.defaults.stacking ?? 'allow',
    priority: String(input.template?.defaults.priority ?? 0),
    accountingTreatment: 'discount_allowed',
    onRefund: 'ignore',
    noPurchaseRoute: false,
  };
}

function capValue(value: string): number | null {
  const parsed = parseCap(value);
  return parsed === 'invalid' ? null : parsed;
}

/**
 * The module's settings input for validated form values and the builder's rule set. Text left
 * blank becomes `null`; times are converted from the campaign zone to instants.
 */
export function toSettingsInput(
  values: CampaignSettingsForm,
  rules: unknown,
  currency: string,
): CampaignSettingsInput & { readonly name: string; readonly schedule: { readonly startsAt: string } } {
  const zone = values.timezone;
  const startsAt = zonedLocalToIso(values.startsAt, zone) ?? new Date(0).toISOString();
  const endsAt = values.endsAt === '' ? null : zonedLocalToIso(values.endsAt, zone);
  const description = values.description.trim();
  const terms = values.terms.trim();
  return {
    name: values.name.trim(),
    description: description === '' ? null : description,
    terms: terms === '' ? null : terms,
    jurisdiction: values.jurisdiction.trim(),
    schedule: {
      startsAt,
      endsAt,
      timezone: zone,
      activeDays: [...values.activeDays].sort((a, b) => a - b),
      activeHours: values.hoursEnabled ? { from: values.hoursFrom, to: values.hoursTo } : null,
    },
    budget: values.budget === null ? null : { amount: values.budget, currency },
    issuanceCap: capValue(values.issuanceCap),
    perCustomerLimit: capValue(values.perCustomerLimit),
    perDayLimit: capValue(values.perDayLimit),
    eligibility: {
      branchIds: [...values.branchIds],
      productIds: [...values.productIds],
      categoryIds: [...values.categoryIds],
      segmentIds: [...values.segmentIds],
    },
    stacking: values.stacking,
    priority: parsePriority(values.priority) ?? 0,
    rules,
    accountingTreatment: values.accountingTreatment,
    onRefund: values.onRefund,
    noPurchaseRoute: values.noPurchaseRoute,
  };
}
