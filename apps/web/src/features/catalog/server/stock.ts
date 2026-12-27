import 'server-only';
import type { StockLevelDto } from '@pravah/inventory';
import { INVENTORY_LIMITS } from '@pravah/inventory';
import { hasPermission, type ActorContext } from '@pravah/kernel';
import { getInventory } from '@/features/inventory/server/inventory';
import type { Container } from '@/server/container';
import type { StockSummary } from '../products/product-row';
import { sumQuantities } from '../shared/quantity';

const PAGE_SIZE = 100;
/** A variant has one row per location; ten pages cover 200 variants in five locations. */
const MAX_PAGES = 10;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/**
 * On-hand stock across locations for the product list's quick stock column. Members without
 * `inventory.view` (and any inventory failure) get no figures: the column then shows a dash
 * instead of failing the product list.
 */
export async function stockSummariesFor(
  ctx: ActorContext,
  container: Container,
  variantIds: readonly string[],
): Promise<ReadonlyMap<string, StockSummary>> {
  const summaries = new Map<string, StockSummary>();
  if (variantIds.length === 0 || !hasPermission(ctx, 'inventory.view')) return summaries;
  const inventory = await getInventory();
  const pages = await Promise.all(
    chunks(variantIds, INVENTORY_LIMITS.maxLookupIds).map(async (ids) => {
      const levels: StockLevelDto[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const result = await inventory.queries.getStockLevels.execute(
          { variantIds: ids, limit: PAGE_SIZE, ...(cursor === undefined ? {} : { cursor }) },
          ctx,
        );
        if (!result.ok) {
          container.platform.logger.warn('stock levels unavailable for the product list', {
            code: result.error.code,
          });
          return levels;
        }
        levels.push(...result.value.items);
        if (result.value.nextCursor === null) break;
        cursor = result.value.nextCursor;
      }
      return levels;
    }),
  );
  const byVariant = new Map<string, StockLevelDto[]>();
  for (const level of pages.flat()) {
    const list = byVariant.get(level.variantId) ?? [];
    list.push(level);
    byVariant.set(level.variantId, list);
  }
  for (const [variantId, levels] of byVariant) {
    summaries.set(variantId, {
      onHand: sumQuantities(levels.map((level) => level.onHand)),
      isLow: levels.some((level) => level.isLow),
    });
  }
  return summaries;
}
