import { z } from 'zod';

/**
 * Inputs of the three public claim routes (SPEC "Claiming vouchers with an invoice"). The same
 * schemas validate the browser forms (messages are stable codes the form translates) and the Server
 * Actions (which never trust the browser). The rewards module re-validates and decides; these only
 * keep obviously wrong submissions from leaving the page.
 */
export const CLAIM_METHODS = ['qr', 'invoice', 'upload'] as const;
export type ClaimMethod = (typeof CLAIM_METHODS)[number];

export const CLAIM_ERROR_CODES = [
  'QR_PAYLOAD_REQUIRED',
  'BUSINESS_REQUIRED',
  'INVOICE_NUMBER_REQUIRED',
  'INVOICE_NUMBER_INVALID',
  'AMOUNT_REQUIRED',
  'AMOUNT_INVALID',
  'DATE_REQUIRED',
  'DATE_INVALID',
  'DATE_IN_FUTURE',
  'DATE_TOO_OLD',
  'FILE_REQUIRED',
  'TOO_MANY_FILES',
  'CAPTCHA_REQUIRED',
] as const;
export type ClaimErrorCode = (typeof CLAIM_ERROR_CODES)[number];

export function isClaimErrorCode(value: string): value is ClaimErrorCode {
  return (CLAIM_ERROR_CODES as readonly string[]).includes(value);
}

/** Claims older than this are refused by the form (campaign rules may be stricter). */
export const CLAIM_MAX_AGE_DAYS = 365;
export const CLAIM_MAX_FILES = 5;
/** ₹10 crore in paise: anything above is a typo, not a shop invoice. */
const MAX_AMOUNT_MINOR = 10_000_000_000n;
const QR_PAYLOAD_MAX = 2048;
const DAY_MS = 86_400_000;

const BUSINESS_SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
const INVOICE_NUMBER = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,39}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNumber(isoDate: string): number | null {
  const match = ISO_DATE.exec(isoDate);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  // Rejects 2026-02-30 and friends, which Date.UTC would silently roll over.
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return time / DAY_MS;
}

const businessSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(BUSINESS_SLUG, 'BUSINESS_REQUIRED');

const invoiceNumber = z
  .string()
  .trim()
  .min(1, 'INVOICE_NUMBER_REQUIRED')
  .regex(INVOICE_NUMBER, 'INVOICE_NUMBER_INVALID');

/** Minor units from `MoneyInput` (a digit string, or null while empty). */
const amountMinor = z
  .string({ error: 'AMOUNT_REQUIRED' })
  .min(1, 'AMOUNT_REQUIRED')
  .refine((value) => {
    if (!/^\d+$/.test(value)) return false;
    const amount = BigInt(value);
    return amount > 0n && amount <= MAX_AMOUNT_MINOR;
  }, 'AMOUNT_INVALID');

function invoiceDate(today: string) {
  const todayNumber = dayNumber(today);
  if (todayNumber === null) throw new RangeError(`today must be YYYY-MM-DD, got ${today}`);
  return z
    .string()
    .min(1, 'DATE_REQUIRED')
    .superRefine((value, ctx) => {
      const day = dayNumber(value);
      if (day === null) ctx.addIssue({ code: 'custom', message: 'DATE_INVALID' });
      else if (day > todayNumber) ctx.addIssue({ code: 'custom', message: 'DATE_IN_FUTURE' });
      else if (todayNumber - day > CLAIM_MAX_AGE_DAYS) ctx.addIssue({ code: 'custom', message: 'DATE_TOO_OLD' });
    });
}

export const QrClaimSchema = z.object({
  payload: z.string().trim().min(1, 'QR_PAYLOAD_REQUIRED').max(QR_PAYLOAD_MAX, 'QR_PAYLOAD_REQUIRED'),
});
export type QrClaimInput = z.input<typeof QrClaimSchema>;

/** `today` is the claimant's calendar date (`YYYY-MM-DD`, India time unless they chose another). */
export function invoiceClaimSchema(today: string) {
  return z.object({
    businessSlug,
    invoiceNumber,
    amountMinor,
    invoiceDate: invoiceDate(today),
  });
}
export type InvoiceClaimInput = z.input<ReturnType<typeof invoiceClaimSchema>>;
export type InvoiceClaimValues = z.output<ReturnType<typeof invoiceClaimSchema>>;

export function uploadClaimSchema(today: string) {
  return invoiceClaimSchema(today).extend({
    fileIds: z.array(z.uuid()).min(1, 'FILE_REQUIRED').max(CLAIM_MAX_FILES, 'TOO_MANY_FILES'),
    captchaToken: z.string().trim().min(1, 'CAPTCHA_REQUIRED'),
  });
}
export type UploadClaimInput = z.input<ReturnType<typeof uploadClaimSchema>>;
export type UploadClaimValues = z.output<ReturnType<typeof uploadClaimSchema>>;

/** `YYYY-MM-DD` of an instant in a time zone (the claimant's "today"). */
export function isoDateIn(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The claim page's starting state from its URL (`/claim?method=invoice&business=chai-point`). */
export function parseClaimParams(params: { readonly method?: string | null; readonly business?: string | null }): {
  readonly method: ClaimMethod;
  readonly businessSlug: string | null;
} {
  const method = (CLAIM_METHODS as readonly string[]).includes(params.method ?? '')
    ? (params.method as ClaimMethod)
    : 'qr';
  const business = params.business?.trim().toLowerCase() ?? '';
  return { method, businessSlug: BUSINESS_SLUG.test(business) ? business : null };
}
