import 'server-only';
import type {
  ExpiringBatchDto,
  MovementDto,
  StockLevelDto,
  TransferDto,
  ValuationReportDto,
} from '@pravah/inventory';
import { INVENTORY_LIMITS } from '@pravah/inventory';
import { asId, hasPermission, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { nextDay, startOfDayIn } from '@/features/catalog/collections/zoned-date';
import type { Container } from '@/server/container';
import { tenantQuery } from '@/server/query';
import type { MovementParams, StockParams, TransferParams } from '../inventory-params';
import { getInventory } from './inventory';

/** Rows per page of the stock, movements and transfers lists. */
export const INVENTORY_PAGE_SIZE = 50;

export interface Location {
  readonly id: string;
  readonly name: string;
}

export interface InventoryAccess {
  readonly view: boolean;
  readonly adjust: boolean;
  readonly transfer: boolean;
  /** Plan tiers: basic stock, full inventory (transfers, ledger), advanced (batches, serials). */
  readonly full: boolean;
  readonly advanced: boolean;
}

/** What every inventory screen shows around its data: locations, permissions, plan tiers. */
export interface InventoryFrame {
  readonly locations: Location[];
  readonly access: InventoryAccess;
  readonly timeZone: string;
}

/** How each stocked item is named on screen, from the catalog's snapshots. */
export interface ItemName {
  readonly name: string;
  readonly sku: string | null;
  readonly unit: string;
}

async function frameOf(container: Container, ctx: ActorContext, organizationId: string, timeZone: string): AsyncResult<InventoryFrame> {
  const id = asId<'OrganizationId'>(organizationId);
  const [branches, full, advanced] = await Promise.all([
    container.organizations.queries.listBranches.execute(ctx),
    container.billing.entitlements.can(id, 'inventory.full'),
    container.billing.entitlements.can(id, 'inventory.advanced'),
  ]);
  if (!branches.ok) return branches;
  return ok({
    locations: branches.value.map((branch) => ({ id: branch.id, name: branch.name })),
    access: {
      view: hasPermission(ctx, 'inventory.view'),
      adjust: hasPermission(ctx, 'inventory.adjust'),
      transfer: hasPermission(ctx, 'inventory.transfer'),
      full,
      advanced,
    },
    timeZone,
  });
}

/**
 * Names of stocked variants through the catalog's snapshots (two hundred per call, in parallel).
 * Variants the catalog cannot name (a member without `product.view`) are left out; screens fall
 * back to a neutral label.
 */
export async function itemNames(
  container: Container,
  ctx: ActorContext,
  variantIds: readonly string[],
): Promise<Record<string, ItemName>> {
  const unique = [...new Set(variantIds)];
  const chunks: string[][] = [];
  for (let index = 0; index < unique.length; index += 200) chunks.push(unique.slice(index, index + 200));
  const results = await Promise.all(
    chunks.map((chunk) => container.catalog.getSnapshots.execute({ variantIds: chunk }, ctx)),
  );
  const names: Record<string, ItemName> = {};
  for (const result of results) {
    if (!result.ok) continue;
    for (const snapshot of result.value) {
      names[snapshot.variantId] = { name: snapshot.displayName, sku: snapshot.sku, unit: snapshot.unit };
    }
  }
  return names;
}

export interface StockPageData {
  readonly frame: InventoryFrame;
  readonly levels: StockLevelDto[];
  readonly nextCursor: string | null;
}

export function loadStockPage(orgSlug: string, params: StockParams): Promise<StockPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const inventory = await getInventory();
    const [frame, page] = await Promise.all([
      frameOf(container, ctx, actor.organization.id, actor.organization.timezone),
      inventory.queries.getStockLevels.execute(
        {
          ...(params.locationId === null ? {} : { locationId: params.locationId }),
          ...(params.search === '' ? {} : { search: params.search }),
          ...(params.lowOnly ? { lowOnly: true } : {}),
          limit: INVENTORY_PAGE_SIZE,
        },
        ctx,
      ),
    ]);
    if (!frame.ok) return frame;
    if (!page.ok) return page;
    return ok({ frame: frame.value, levels: [...page.value.items], nextCursor: page.value.nextCursor });
  });
}

/** A calendar day ("2026-10-01") as the first or last instant of it in the organization's zone. */
function dayBoundary(day: string, timeZone: string, endOfDay: boolean): string {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  const calendarDay = { year, month, day: date };
  if (!endOfDay) return startOfDayIn(calendarDay, timeZone);
  return new Date(Date.parse(startOfDayIn(nextDay(calendarDay), timeZone)) - 1).toISOString();
}

export interface MovementsPageData {
  readonly frame: InventoryFrame;
  readonly movements: MovementDto[];
  readonly nextCursor: string | null;
  readonly names: Record<string, ItemName>;
}

export function movementsQuery(params: MovementParams, timeZone: string) {
  return {
    ...(params.locationId === null ? {} : { locationId: params.locationId }),
    ...(params.type === null ? {} : { type: params.type }),
    ...(params.from === null ? {} : { from: dayBoundary(params.from, timeZone, false) }),
    ...(params.to === null ? {} : { to: dayBoundary(params.to, timeZone, true) }),
    limit: INVENTORY_PAGE_SIZE,
  };
}

/** The movements ledger (needs `inventory.full`: the page shows the upgrade prompt otherwise). */
export function loadMovementsPage(orgSlug: string, params: MovementParams): Promise<MovementsPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const frame = await frameOf(container, ctx, actor.organization.id, actor.organization.timezone);
    if (!frame.ok) return frame;
    if (!frame.value.access.full) return ok({ frame: frame.value, movements: [], nextCursor: null, names: {} });
    const inventory = await getInventory();
    const page = await inventory.queries.getMovements.execute(
      movementsQuery(params, actor.organization.timezone),
      ctx,
    );
    if (!page.ok) return page;
    const names = await itemNames(container, ctx, page.value.items.map((movement) => movement.variantId));
    return ok({ frame: frame.value, movements: [...page.value.items], nextCursor: page.value.nextCursor, names });
  });
}

export interface TransfersPageData {
  readonly frame: InventoryFrame;
  readonly transfers: TransferDto[];
  readonly nextCursor: string | null;
  readonly names: Record<string, ItemName>;
}

export function loadTransfersPage(orgSlug: string, params: TransferParams): Promise<TransfersPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const frame = await frameOf(container, ctx, actor.organization.id, actor.organization.timezone);
    if (!frame.ok) return frame;
    if (!frame.value.access.full) return ok({ frame: frame.value, transfers: [], nextCursor: null, names: {} });
    const inventory = await getInventory();
    const page = await inventory.queries.listTransfers.execute(
      {
        ...(params.status === null ? {} : { status: params.status }),
        ...(params.locationId === null ? {} : { locationId: params.locationId }),
        limit: INVENTORY_PAGE_SIZE,
      },
      ctx,
    );
    if (!page.ok) return page;
    const variantIds = page.value.items.flatMap((transfer) => transfer.lines.map((line) => line.variantId));
    const names = await itemNames(container, ctx, variantIds);
    return ok({ frame: frame.value, transfers: [...page.value.items], nextCursor: page.value.nextCursor, names });
  });
}

export interface BatchesPageData {
  readonly frame: InventoryFrame;
  readonly batches: ExpiringBatchDto[];
}

export function loadBatchesPage(orgSlug: string, days: number | null, locationId: string | null): Promise<BatchesPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const frame = await frameOf(container, ctx, actor.organization.id, actor.organization.timezone);
    if (!frame.ok) return frame;
    if (!frame.value.access.advanced) return ok({ frame: frame.value, batches: [] });
    const inventory = await getInventory();
    const batches = await inventory.queries.getExpiringBatches.execute(
      {
        ...(days === null ? {} : { days: Math.min(days, INVENTORY_LIMITS.maxReportDays) }),
        ...(locationId === null ? {} : { locationId }),
      },
      ctx,
    );
    if (!batches.ok) return batches;
    return ok({ frame: frame.value, batches: [...batches.value] });
  });
}

export interface ValuationPageData {
  readonly frame: InventoryFrame;
  readonly report: ValuationReportDto;
}

export function loadValuationPage(orgSlug: string, locationId: string | null): Promise<ValuationPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const inventory = await getInventory();
    const [frame, report] = await Promise.all([
      frameOf(container, ctx, actor.organization.id, actor.organization.timezone),
      inventory.queries.getValuationReport.execute(locationId === null ? {} : { locationId }, ctx),
    ]);
    if (!frame.ok) return frame;
    if (!report.ok) return report;
    return ok({ frame: frame.value, report: report.value });
  });
}
