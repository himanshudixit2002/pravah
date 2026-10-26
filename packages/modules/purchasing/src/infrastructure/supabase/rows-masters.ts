import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { type ExpenseCategoryProps } from '../../domain/expense-category';
import { type RecurringExpenseProps } from '../../domain/recurring-expense';
import { GST_TREATMENTS, PAYMENT_METHODS, RECURRENCE_FREQUENCIES } from '../../domain/types';
import { type VendorProps } from '../../domain/vendor';
import {
  Big,
  BreakupJson,
  DateOnly,
  Timestamp,
  Uuid,
  breakupJson,
  dateOrNull,
  instant,
  instantOrNull,
  isoOrNull,
  toBreakup,
  totalsOf,
} from './rows-common';
import { isoDate } from '../../domain/dates';

const Text = z.string().nullable();

export const VendorRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  name: z.string(),
  legal_name: Text,
  gst_treatment: z.enum(GST_TREATMENTS),
  gstin: Text,
  pan: Text,
  state_code: Text,
  email: Text,
  phone: Text,
  contact_person: Text,
  address: z.object({
    line1: Text.optional(),
    line2: Text.optional(),
    city: Text.optional(),
    state: Text.optional(),
    pincode: Text.optional(),
    country: z.string().optional(),
  }),
  payment_terms_days: z.number().int(),
  bank_account_holder: Text,
  bank_name: Text,
  bank_account_masked: Text,
  bank_ifsc: Text,
  bank_upi_id: Text,
  notes: Text,
  version: z.number().int(),
  created_at: Timestamp,
  updated_at: Timestamp,
  deleted_at: Timestamp.nullable(),
});
export type VendorRow = z.output<typeof VendorRowSchema>;

export function toVendor(row: VendorRow): VendorProps {
  const bank = {
    accountHolder: row.bank_account_holder,
    bankName: row.bank_name,
    accountNumberMasked: row.bank_account_masked,
    ifsc: row.bank_ifsc,
    upiId: row.bank_upi_id,
  };
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    name: row.name,
    legalName: row.legal_name,
    gstTreatment: row.gst_treatment,
    gstin: row.gstin,
    pan: row.pan,
    stateCode: row.state_code,
    email: row.email,
    phone: row.phone,
    contactPerson: row.contact_person,
    address: {
      line1: row.address.line1 ?? null,
      line2: row.address.line2 ?? null,
      city: row.address.city ?? null,
      state: row.address.state ?? null,
      pincode: row.address.pincode ?? null,
      country: row.address.country ?? 'IN',
    },
    paymentTermsDays: row.payment_terms_days,
    bank: Object.values(bank).every((v) => v === null) ? null : bank,
    notes: row.notes,
    archivedAt: instantOrNull(row.deleted_at),
    version: row.version,
    createdAt: instant(row.created_at),
    updatedAt: instant(row.updated_at),
  };
}

/** The columns members write directly (RLS: purchase.manage). */
export function vendorColumns(v: VendorProps): Record<string, unknown> {
  return {
    name: v.name,
    legal_name: v.legalName,
    gst_treatment: v.gstTreatment,
    gstin: v.gstin,
    pan: v.pan,
    state_code: v.stateCode,
    email: v.email,
    phone: v.phone,
    contact_person: v.contactPerson,
    address: { ...v.address },
    payment_terms_days: v.paymentTermsDays,
    bank_account_holder: v.bank?.accountHolder ?? null,
    bank_name: v.bank?.bankName ?? null,
    bank_account_masked: v.bank?.accountNumberMasked ?? null,
    bank_ifsc: v.bank?.ifsc ?? null,
    bank_upi_id: v.bank?.upiId ?? null,
    notes: v.notes,
    deleted_at: isoOrNull(v.archivedAt),
  };
}

export const CategoryRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  key: z.string(),
  name: z.string(),
  is_system: z.boolean(),
  is_active: z.boolean(),
  created_at: Timestamp,
});

export function toCategory(row: z.output<typeof CategoryRowSchema>): ExpenseCategoryProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    key: row.key,
    name: row.name,
    isSystem: row.is_system,
    isActive: row.is_active,
    createdAt: instant(row.created_at),
  };
}

export const RecurringRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  name: z.string(),
  category_key: z.string(),
  description: z.string(),
  vendor_id: Uuid.nullable(),
  branch_id: Uuid.nullable(),
  currency: z.string().length(3),
  tax_rate_bp: z.number().int(),
  subtotal_minor: Big,
  tax_total_minor: Big,
  total_minor: Big,
  tax_breakup: BreakupJson,
  method: z.enum(PAYMENT_METHODS),
  paid_from_account_id: Uuid.nullable(),
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  start_on: DateOnly,
  end_on: DateOnly.nullable(),
  occurrences_run: z.number().int(),
  next_run_on: DateOnly.nullable(),
  last_run_on: DateOnly.nullable(),
  is_active: z.boolean(),
  version: z.number().int(),
  created_at: Timestamp,
  updated_at: Timestamp,
});

export function toRecurring(row: z.output<typeof RecurringRowSchema>): RecurringExpenseProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    name: row.name,
    categoryKey: row.category_key,
    description: row.description,
    vendorId: row.vendor_id === null ? null : asId(row.vendor_id),
    branchId: row.branch_id === null ? null : asId(row.branch_id),
    currency: row.currency,
    taxRateBasisPoints: row.tax_rate_bp,
    totals: totalsOf(row.subtotal_minor, row.tax_total_minor, row.total_minor, row.currency),
    taxBreakup: toBreakup(row.tax_breakup),
    method: row.method,
    paidFromAccountId: row.paid_from_account_id === null ? null : asId(row.paid_from_account_id),
    frequency: row.frequency,
    startOn: isoDate(row.start_on),
    endOn: dateOrNull(row.end_on),
    occurrencesRun: row.occurrences_run,
    nextRunOn: dateOrNull(row.next_run_on),
    lastRunOn: dateOrNull(row.last_run_on),
    isActive: row.is_active,
    version: row.version,
    createdAt: instant(row.created_at),
    updatedAt: instant(row.updated_at),
  };
}

/** Columns of a new template (the guard resets the run state, priced amounts are fixed on insert). */
export function recurringColumns(r: RecurringExpenseProps): Record<string, unknown> {
  return {
    id: r.id,
    organization_id: r.organizationId,
    name: r.name,
    category_key: r.categoryKey,
    description: r.description,
    vendor_id: r.vendorId,
    branch_id: r.branchId,
    currency: r.currency,
    tax_rate_bp: r.taxRateBasisPoints,
    subtotal_minor: r.totals.subtotal.amount.toString(),
    tax_total_minor: r.totals.taxTotal.amount.toString(),
    total_minor: r.totals.total.amount.toString(),
    tax_breakup: breakupJson(r.taxBreakup),
    method: r.method,
    paid_from_account_id: r.paidFromAccountId,
    frequency: r.frequency,
    start_on: r.startOn,
    end_on: r.endOn,
    is_active: r.isActive,
  };
}
