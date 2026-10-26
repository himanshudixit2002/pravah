import { asId, type BranchId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { unsafeLocalDate, type LocalDate } from '../local-date';
import { type InvoiceFactInput, type SalesAdjustmentInput } from '../sales';

/** Deterministic ids and builders shared by the domain and application tests. */
export const ORG_A = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
) as OrganizationId;
export const ORG_B = asId<'OrganizationId'>(
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
) as OrganizationId;
export const BRANCH_1 = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as BranchId;
export const BRANCH_2 = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b002') as BranchId;
export const CUSTOMER_1 = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001') as CustomerId;
export const CUSTOMER_2 = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000002') as CustomerId;
export const PRODUCT_1 = 'dddddddd-0000-4000-8000-000000000001';
export const PRODUCT_2 = 'dddddddd-0000-4000-8000-000000000002';
export const VARIANT_1 = 'eeeeeeee-0000-4000-8000-000000000001';

export function day(value: string): LocalDate {
  return unsafeLocalDate(value);
}

/** An invoice of ₹1,180 (₹1,000 + 18% GST) with one product line, issued at branch 1. */
export function anInvoice(overrides: Partial<InvoiceFactInput> = {}): InvoiceFactInput {
  return {
    organizationId: ORG_A,
    invoiceId: 'f0000000-0000-4000-8000-000000000001',
    branchId: BRANCH_1,
    customerId: CUSTOMER_1,
    day: day('2026-10-20'),
    dueDay: day('2026-11-19'),
    currency: 'INR',
    subtotal: 100_000n,
    discount: 0n,
    tax: 18_000n,
    total: 118_000n,
    lines: [
      {
        productId: PRODUCT_1,
        variantId: VARIANT_1,
        label: 'Masala chai',
        unit: 'pcs',
        quantityScaled: 2_000n,
        revenue: 118_000n,
      },
    ],
    ...overrides,
  };
}

export function aPayment(overrides: Partial<SalesAdjustmentInput> = {}): SalesAdjustmentInput {
  return {
    organizationId: ORG_A,
    kind: 'payment',
    documentType: 'invoice',
    documentId: 'f0000000-0000-4000-8000-000000000001',
    day: day('2026-10-21'),
    currency: 'INR',
    amount: 50_000n,
    taxable: 0n,
    method: 'upi',
    ...overrides,
  };
}
