import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type DeliveryChallan } from '../domain/challan';
import { SalesErrors } from '../domain/errors';
import { type Quotation } from '../domain/quotation';
import { type RecurringInvoice } from '../domain/recurring';
import { type SalesOrder } from '../domain/sales-order';
import { type SalesDeps } from './deps';
import { requireBranch } from './access';

export async function loadQuotation(
  deps: Pick<SalesDeps, 'quotations'>,
  ctx: ActorContext,
  org: OrganizationId,
  id: string,
): AsyncResult<Quotation> {
  const found = await deps.quotations.findById(org, asId(id));
  if (!found.ok) return found;
  if (found.value === null) return err(SalesErrors.QuotationNotFound({ quotationId: id }));
  const branch = requireBranch(ctx, found.value.snapshot().branchId);
  return branch.ok ? ok(found.value) : branch;
}

export async function loadSalesOrder(
  deps: Pick<SalesDeps, 'salesOrders'>,
  ctx: ActorContext,
  org: OrganizationId,
  id: string,
): AsyncResult<SalesOrder> {
  const found = await deps.salesOrders.findById(org, asId(id));
  if (!found.ok) return found;
  if (found.value === null) return err(SalesErrors.SalesOrderNotFound({ salesOrderId: id }));
  const branch = requireBranch(ctx, found.value.snapshot().branchId);
  return branch.ok ? ok(found.value) : branch;
}

export async function loadChallan(
  deps: Pick<SalesDeps, 'challans'>,
  ctx: ActorContext,
  org: OrganizationId,
  id: string,
): AsyncResult<DeliveryChallan> {
  const found = await deps.challans.findById(org, asId(id));
  if (!found.ok) return found;
  if (found.value === null) return err(SalesErrors.ChallanNotFound({ challanId: id }));
  const branch = requireBranch(ctx, found.value.snapshot().branchId);
  return branch.ok ? ok(found.value) : branch;
}

export async function loadRecurring(
  deps: Pick<SalesDeps, 'recurring'>,
  org: OrganizationId,
  id: string,
): AsyncResult<RecurringInvoice> {
  const found = await deps.recurring.findById(org, asId(id));
  if (!found.ok) return found;
  return found.value === null ? err(SalesErrors.RecurringNotFound({ recurringInvoiceId: id })) : ok(found.value);
}
