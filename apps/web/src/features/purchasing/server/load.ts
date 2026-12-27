import 'server-only';
import type {
  ExpenseCategoryDto,
  ExpenseDto,
  PayablesSummaryDto,
  PurchaseOrderDto,
  PurchaseOrderStatus,
  RecurringExpenseDto,
  VendorBillDto,
  VendorBillStatus,
  VendorDto,
} from '@pravah/purchasing';
import { asId, hasPermission, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type Container } from '@/server/container';
import { tenantQuery } from '@/server/query';
import { getPurchasing } from './purchasing';

export const PURCHASING_PAGE_SIZE = 50;

export interface Location {
  readonly id: string;
  readonly name: string;
}

export interface PurchasingAccess {
  readonly purchase: boolean;
  readonly expense: boolean;
  readonly ledgerView: boolean;
  readonly inventoryAdjust: boolean;
  /** Batches and expiry on goods receipts need the advanced inventory tier. */
  readonly batches: boolean;
  /** Expenses need income and expense accounting in the plan. */
  readonly accounting: boolean;
}

export interface PurchasingFrame {
  readonly locations: Location[];
  readonly access: PurchasingAccess;
  readonly currency: string;
  readonly timeZone: string;
}

export interface VendorOption {
  readonly id: string;
  readonly name: string;
  readonly archived: boolean;
}

async function frameOf(
  container: Container,
  ctx: ActorContext,
  organization: { readonly id: string; readonly currency: string; readonly timezone: string },
): AsyncResult<PurchasingFrame> {
  const id = asId<'OrganizationId'>(organization.id);
  const [branches, batches, accounting] = await Promise.all([
    container.organizations.queries.listBranches.execute(ctx),
    container.billing.entitlements.can(id, 'inventory.advanced'),
    container.billing.entitlements.can(id, 'accounting.basic'),
  ]);
  if (!branches.ok) return branches;
  return ok({
    locations: branches.value.map((branch) => ({ id: branch.id, name: branch.name })),
    access: {
      purchase: hasPermission(ctx, 'purchase.manage'),
      expense: hasPermission(ctx, 'expense.manage'),
      ledgerView: hasPermission(ctx, 'ledger.view'),
      inventoryAdjust: hasPermission(ctx, 'inventory.adjust'),
      batches,
      accounting,
    },
    currency: organization.currency,
    timeZone: organization.timezone,
  });
}

/** Vendors for pickers and for naming documents: the first hundred, plus any named ones missing. */
async function vendorOptions(ctx: ActorContext, mustInclude: readonly string[]): AsyncResult<VendorOption[]> {
  const purchasing = await getPurchasing();
  const page = await purchasing.queries.listVendors.execute({ limit: 100, includeArchived: true }, ctx);
  if (!page.ok) return page;
  const known = new Map(page.value.items.map((vendor) => [vendor.id, vendor]));
  const missing = [...new Set(mustInclude)].filter((id) => !known.has(id));
  const extra = await Promise.all(missing.map((vendorId) => purchasing.queries.getVendor.execute({ vendorId }, ctx)));
  for (const vendor of extra) if (vendor.ok) known.set(vendor.value.id, vendor.value);
  return ok(
    [...known.values()].map((vendor) => ({ id: vendor.id, name: vendor.name, archived: vendor.archivedAt !== null })),
  );
}

export interface PayablesPageData {
  readonly frame: PurchasingFrame;
  readonly summary: PayablesSummaryDto | null;
}

export function loadPayablesPage(orgSlug: string): Promise<PayablesPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const purchasing = await getPurchasing();
    const [frame, summary] = await Promise.all([
      frameOf(container, ctx, actor.organization),
      purchasing.queries.getPayablesSummary.execute({ topVendors: 5 }, ctx),
    ]);
    if (!frame.ok) return frame;
    return ok({ frame: frame.value, summary: summary.ok ? summary.value : null });
  });
}

export interface VendorsPageData {
  readonly frame: PurchasingFrame;
  readonly vendors: VendorDto[];
  readonly nextCursor: string | null;
}

export function loadVendorsPage(orgSlug: string, search: string, includeArchived: boolean): Promise<VendorsPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const purchasing = await getPurchasing();
    const [frame, page] = await Promise.all([
      frameOf(container, ctx, actor.organization),
      purchasing.queries.listVendors.execute(
        { ...(search === '' ? {} : { search }), includeArchived, limit: PURCHASING_PAGE_SIZE },
        ctx,
      ),
    ]);
    if (!frame.ok) return frame;
    if (!page.ok) return page;
    return ok({ frame: frame.value, vendors: [...page.value.items], nextCursor: page.value.nextCursor });
  });
}

export interface OrdersPageData {
  readonly frame: PurchasingFrame;
  readonly orders: PurchaseOrderDto[];
  readonly nextCursor: string | null;
  readonly vendors: VendorOption[];
}

export function loadOrdersPage(orgSlug: string, status: PurchaseOrderStatus | null): Promise<OrdersPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const purchasing = await getPurchasing();
    const [frame, page] = await Promise.all([
      frameOf(container, ctx, actor.organization),
      purchasing.queries.listPurchaseOrders.execute(
        { ...(status === null ? {} : { statuses: [status] }), limit: PURCHASING_PAGE_SIZE },
        ctx,
      ),
    ]);
    if (!frame.ok) return frame;
    if (!page.ok) return page;
    const vendors = await vendorOptions(ctx, page.value.items.map((order) => order.vendorId));
    if (!vendors.ok) return vendors;
    return ok({ frame: frame.value, orders: [...page.value.items], nextCursor: page.value.nextCursor, vendors: vendors.value });
  });
}

export type BillsDueFilter = 'overdue' | 'due_soon';

export interface BillsPageData {
  readonly frame: PurchasingFrame;
  readonly bills: VendorBillDto[];
  readonly nextCursor: string | null;
  readonly vendors: VendorOption[];
  readonly categories: ExpenseCategoryDto[];
}

export function loadBillsPage(
  orgSlug: string,
  status: VendorBillStatus | null,
  due: BillsDueFilter | null,
): Promise<BillsPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const purchasing = await getPurchasing();
    const [frame, page, categories] = await Promise.all([
      frameOf(container, ctx, actor.organization),
      purchasing.queries.listBills.execute(
        {
          ...(status === null ? {} : { statuses: [status] }),
          ...(due === null ? {} : { due }),
          limit: PURCHASING_PAGE_SIZE,
        },
        ctx,
      ),
      purchasing.queries.listExpenseCategories.execute({}, ctx),
    ]);
    if (!frame.ok) return frame;
    if (!page.ok) return page;
    const vendors = await vendorOptions(ctx, page.value.items.map((bill) => bill.vendorId));
    if (!vendors.ok) return vendors;
    return ok({
      frame: frame.value,
      bills: [...page.value.items],
      nextCursor: page.value.nextCursor,
      vendors: vendors.value,
      categories: categories.ok ? categories.value : [],
    });
  });
}

export interface ExpensesPageData {
  readonly frame: PurchasingFrame;
  readonly expenses: ExpenseDto[];
  readonly nextCursor: string | null;
  readonly categories: ExpenseCategoryDto[];
  readonly recurring: RecurringExpenseDto[];
  readonly vendors: VendorOption[];
}

export function loadExpensesPage(orgSlug: string, categoryKey: string | null): Promise<ExpensesPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const purchasing = await getPurchasing();
    const [frame, page, categories, recurring] = await Promise.all([
      frameOf(container, ctx, actor.organization),
      purchasing.queries.listExpenses.execute(
        { ...(categoryKey === null ? {} : { categoryKey }), limit: PURCHASING_PAGE_SIZE },
        ctx,
      ),
      purchasing.queries.listExpenseCategories.execute({}, ctx),
      purchasing.queries.listRecurringExpenses.execute({}, ctx),
    ]);
    if (!frame.ok) return frame;
    if (!page.ok) return page;
    if (!categories.ok) return categories;
    const vendors = await vendorOptions(ctx, page.value.items.flatMap((expense) => (expense.vendorId ? [expense.vendorId] : [])));
    if (!vendors.ok) return vendors;
    return ok({
      frame: frame.value,
      expenses: [...page.value.items],
      nextCursor: page.value.nextCursor,
      categories: categories.value,
      recurring: recurring.ok ? recurring.value : [],
      vendors: vendors.value,
    });
  });
}
