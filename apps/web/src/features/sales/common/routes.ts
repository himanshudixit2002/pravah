import type { Route } from 'next';
import { dashboardBase } from '@/navigation/dashboard';

/**
 * Links inside the sales, POS, orders and customers surfaces. Paths with an organization slug are
 * not literals, so they are typed as `Route` here once instead of at every `<Link>`.
 */
const at = (orgSlug: string, path: string) => `${dashboardBase(orgSlug)}/${path}` as Route;
const id = (value: string) => encodeURIComponent(value);

export const salesRoutes = {
  invoices: (orgSlug: string) => at(orgSlug, 'sales/invoices'),
  newInvoice: (orgSlug: string) => at(orgSlug, 'sales/invoices/new'),
  newInvoiceFor: (orgSlug: string, customerId: string) =>
    at(orgSlug, `sales/invoices/new?customer=${id(customerId)}`),
  invoice: (orgSlug: string, invoiceId: string) => at(orgSlug, `sales/invoices/${id(invoiceId)}`),
  invoicePrint: (orgSlug: string, invoiceId: string) =>
    at(orgSlug, `sales/invoices/${id(invoiceId)}/print`),
  /** A Route Handler (`pdf/route.ts`): use it in a plain `<a download>`. */
  invoicePdf: (orgSlug: string, invoiceId: string) =>
    `${dashboardBase(orgSlug)}/sales/invoices/${id(invoiceId)}/pdf`,
  quotations: (orgSlug: string) => at(orgSlug, 'sales/quotations'),
  newQuotation: (orgSlug: string) => at(orgSlug, 'sales/quotations/new'),
  quotation: (orgSlug: string, quotationId: string) =>
    at(orgSlug, `sales/quotations/${id(quotationId)}`),
  salesOrders: (orgSlug: string) => at(orgSlug, 'sales/orders'),
  newSalesOrder: (orgSlug: string) => at(orgSlug, 'sales/orders/new'),
  salesOrder: (orgSlug: string, salesOrderId: string) =>
    at(orgSlug, `sales/orders/${id(salesOrderId)}`),
  creditNotes: (orgSlug: string) => at(orgSlug, 'sales/credit-notes'),
  recurring: (orgSlug: string) => at(orgSlug, 'sales/recurring'),
  newRecurring: (orgSlug: string) => at(orgSlug, 'sales/recurring/new'),
} as const;

export const posRoutes = {
  pos: (orgSlug: string) => at(orgSlug, 'pos'),
} as const;

export const orderRoutes = {
  orders: (orgSlug: string) => at(orgSlug, 'orders'),
  order: (orgSlug: string, orderId: string) => at(orgSlug, `orders/${id(orderId)}`),
} as const;

export const customerRoutes = {
  customers: (orgSlug: string) => at(orgSlug, 'customers'),
  customersInSegment: (orgSlug: string, segmentId: string) =>
    at(orgSlug, `customers?segment=${id(segmentId)}`),
  newCustomer: (orgSlug: string) => at(orgSlug, 'customers/new'),
  customer: (orgSlug: string, customerId: string) => at(orgSlug, `customers/${id(customerId)}`),
  segments: (orgSlug: string) => at(orgSlug, 'customers/segments'),
  importCustomers: (orgSlug: string) => at(orgSlug, 'customers/import'),
  duplicates: (orgSlug: string) => at(orgSlug, 'customers/duplicates'),
} as const;
