import { err, type BranchId, type CustomerId, type DomainError, type Result } from '@pravah/kernel';
import { type CustomerSnapshot } from './customer-snapshot';
import { type Discount } from './discount';
import { SalesErrors } from './errors';
import { verifyTotals, type PricedDocument } from './pricing';
import { type RoundingPolicy } from './tax-computation';

/**
 * What quotations and sales orders carry, priced the same way as invoices so converting a
 * document copies its lines and totals without re-pricing surprises.
 */
export interface CommercialContent {
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId | null;
  readonly customer: CustomerSnapshot | null;
  readonly placeOfSupplyStateCode: string;
  readonly supplierStateCode: string;
  readonly reverseCharge: boolean;
  readonly roundingPolicy: RoundingPolicy;
  readonly priced: PricedDocument;
  readonly billDiscount: Discount | null;
  readonly notes: string | null;
  readonly terms: string | null;
}

export function validateContent(content: CommercialContent): Result<void, DomainError> {
  if (content.priced.lines.length === 0) return err(SalesErrors.InvoiceEmpty());
  return verifyTotals(content.priced, content.reverseCharge);
}

/** Where a converted document went. */
export interface ConversionRef {
  readonly type: 'sales_order' | 'invoice';
  readonly id: string;
}
