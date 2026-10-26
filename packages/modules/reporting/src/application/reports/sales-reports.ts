import { Money, Quantity, asId, isUnitCode, ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { LocalDateSchema, UuidSchema } from '../../contracts/common';
import { shareBasisPoints } from '../../domain/comparison';
import { type LocalDate } from '../../domain/local-date';
import { addMeasures, emptyMeasures, netSales, type SalesMeasures } from '../../domain/measures';
import { dayRange } from '../../domain/period';
import { reportTable, type ReportRow, type ReportTable } from '../../domain/report-table';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { defineReport, type ReportDefinition } from '../report-registry';

type Deps = Pick<ReportingDeps, 'dashboard' | 'calendar'>;

const RangeParams = z.object({
  from: LocalDateSchema,
  to: LocalDateSchema,
  branchId: UuidSchema.nullish(),
});

const RankingParams = RangeParams.extend({ limit: z.number().int().min(1).max(500).default(50) });

/** Quantities whose unit the kernel does not know (data from another version) fall back to pcs. */
function quantityOf(scaled: bigint, unit: string): Quantity {
  return Quantity.fromScaled(scaled, isUnitCode(unit) ? unit : 'pcs');
}

function dailySummary(deps: Deps): ReportDefinition {
  return defineReport({
    id: 'sales.daily-summary',
    category: 'sales',
    title: 'Daily sales summary',
    description: 'Invoices, tax, credit notes, collections and refunds per day.',
    parametersSchema: RangeParams,
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      const scope = resolveScope(ctx, params.branchId);
      if (!scope.ok) return scope;
      const range = dayRange(params.from, params.to);
      if (!range.ok) return range;
      const series = await deps.dashboard.salesSeries(org.value, scope.value, range.value, 'day');
      if (!series.ok) return series;
      const money = (amount: bigint) => Money.of(amount, deps.calendar.currency);
      const toRow = (start: LocalDate | null, m: SalesMeasures): ReportRow => ({
        day: start,
        invoices: m.invoiceCount,
        subtotal: money(m.subtotal),
        discount: money(m.discount),
        tax: money(m.tax),
        total: money(m.total),
        creditNotes: money(m.creditNotes),
        netSales: money(netSales(m)),
        collected: money(m.collected),
        refunds: money(m.refunds),
        orders: m.orderCount,
      });
      const rows = series.value.map((point) => toRow(point.start, point.measures));
      const totals = series.value.reduce(
        (acc, point) => addMeasures(acc, point.measures),
        emptyMeasures(),
      );
      return ok(
        reportTable(
          [
            { key: 'day', label: 'Day', type: 'date' },
            { key: 'invoices', label: 'Invoices', type: 'integer' },
            { key: 'subtotal', label: 'Subtotal', type: 'money' },
            { key: 'discount', label: 'Discount', type: 'money' },
            { key: 'tax', label: 'Tax', type: 'money' },
            { key: 'total', label: 'Invoiced', type: 'money' },
            { key: 'creditNotes', label: 'Credit notes', type: 'money' },
            { key: 'netSales', label: 'Net sales', type: 'money' },
            { key: 'collected', label: 'Collected', type: 'money' },
            { key: 'refunds', label: 'Refunds', type: 'money' },
            { key: 'orders', label: 'Orders', type: 'integer' },
          ],
          rows,
          toRow(null, totals),
        ),
      );
    },
  });
}

function topProducts(deps: Deps): ReportDefinition {
  return defineReport({
    id: 'sales.top-products',
    category: 'sales',
    title: 'Top products',
    description: 'Products ranked by revenue, with quantity and share of product sales.',
    parametersSchema: RankingParams,
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      const scope = resolveScope(ctx, params.branchId);
      if (!scope.ok) return scope;
      const range = dayRange(params.from, params.to);
      if (!range.ok) return range;
      const ranking = await deps.dashboard.topProducts(
        org.value,
        scope.value,
        range.value,
        params.limit,
      );
      if (!ranking.ok) return ranking;
      return ok(
        reportTable(
          [
            { key: 'product', label: 'Product', type: 'text' },
            { key: 'productId', label: 'Product id', type: 'text' },
            { key: 'variantId', label: 'Variant id', type: 'text' },
            { key: 'quantity', label: 'Quantity', type: 'quantity' },
            { key: 'revenue', label: 'Revenue', type: 'money' },
            { key: 'share', label: 'Share', type: 'percent' },
          ],
          ranking.value.items.map((item) => ({
            product: item.label,
            productId: item.productId,
            variantId: item.variantId,
            quantity: quantityOf(item.quantityScaled, item.unit),
            revenue: Money.of(item.revenue, item.currency),
            share: shareBasisPoints(item.revenue, ranking.value.total),
          })),
        ),
      );
    },
  });
}

function topCustomers(deps: Deps): ReportDefinition {
  return defineReport({
    id: 'customers.top-customers',
    category: 'customers',
    title: 'Top customers',
    description: 'Customers ranked by invoiced value.',
    parametersSchema: RankingParams,
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      const scope = resolveScope(ctx, params.branchId);
      if (!scope.ok) return scope;
      const range = dayRange(params.from, params.to);
      if (!range.ok) return range;
      const ranking = await deps.dashboard.topCustomers(
        org.value,
        scope.value,
        range.value,
        params.limit,
      );
      if (!ranking.ok) return ranking;
      return ok(
        reportTable(
          [
            { key: 'customerId', label: 'Customer id', type: 'text' },
            { key: 'invoices', label: 'Invoices', type: 'integer' },
            { key: 'revenue', label: 'Revenue', type: 'money' },
            { key: 'share', label: 'Share', type: 'percent' },
          ],
          ranking.value.items.map((item) => ({
            customerId: asId<'CustomerId'>(item.customerId),
            invoices: item.invoiceCount,
            revenue: Money.of(item.revenue, item.currency),
            share: shareBasisPoints(item.revenue, ranking.value.total),
          })),
        ),
      );
    },
  });
}

export function salesReports(deps: Deps): readonly ReportDefinition[] {
  return [dailySummary(deps), topProducts(deps), topCustomers(deps)];
}
