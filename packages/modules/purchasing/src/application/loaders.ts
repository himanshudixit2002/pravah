import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { PurchasingErrors } from '../domain/errors';
import { type PurchaseOrderProps } from '../domain/purchase-order';
import { type VendorBillProps } from '../domain/vendor-bill';
import { type VendorProps } from '../domain/vendor';
import { type PurchaseOrderId, type VendorBillId, type VendorId } from '../domain/types';
import { type PurchasingDeps } from './deps';

/** Loads a vendor of the organization (archived ones included) or `PURCHASING_VENDOR_NOT_FOUND`. */
export async function loadVendor(
  deps: Pick<PurchasingDeps, 'vendors'>,
  organizationId: OrganizationId,
  vendorId: string,
): AsyncResult<VendorProps> {
  const found = await deps.vendors.findById(organizationId, vendorId as VendorId);
  if (!found.ok) return found;
  return found.value === null
    ? err(PurchasingErrors.VendorNotFound({ vendorId }))
    : ok(found.value);
}

/** A vendor new documents may name: present and not archived. */
export async function loadActiveVendor(
  deps: Pick<PurchasingDeps, 'vendors'>,
  organizationId: OrganizationId,
  vendorId: string,
): AsyncResult<VendorProps> {
  const vendor = await loadVendor(deps, organizationId, vendorId);
  if (!vendor.ok) return vendor;
  return vendor.value.archivedAt === null
    ? vendor
    : err(PurchasingErrors.VendorArchived({ vendorId }));
}

export async function loadPurchaseOrder(
  deps: Pick<PurchasingDeps, 'purchaseOrders'>,
  organizationId: OrganizationId,
  purchaseOrderId: string,
): AsyncResult<PurchaseOrderProps> {
  const found = await deps.purchaseOrders.findById(
    organizationId,
    purchaseOrderId as PurchaseOrderId,
  );
  if (!found.ok) return found;
  return found.value === null
    ? err(PurchasingErrors.PurchaseOrderNotFound({ purchaseOrderId }))
    : ok(found.value);
}

export async function loadBill(
  deps: Pick<PurchasingDeps, 'bills'>,
  organizationId: OrganizationId,
  billId: string,
): AsyncResult<VendorBillProps> {
  const found = await deps.bills.findById(organizationId, billId as VendorBillId);
  if (!found.ok) return found;
  return found.value === null ? err(PurchasingErrors.BillNotFound({ billId })) : ok(found.value);
}
