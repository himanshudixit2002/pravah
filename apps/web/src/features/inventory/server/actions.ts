'use server';

import type {
  AdjustResultDto,
  MovementDto,
  SerialDto,
  StockLevelDto,
  TransferDto,
} from '@pravah/inventory';
import {
  AdjustStockInputSchema,
  CancelTransferInputSchema,
  CreateTransferInputSchema,
  DispatchTransferInputSchema,
  LookupSerialInputSchema,
  ReceiveTransferInputSchema,
  SetReorderLevelInputSchema,
} from '@pravah/inventory';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { OrgScope } from '@/features/catalog/shared/org-slug';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { readMovementParams, readStockParams } from '../inventory-params';
import { getInventory } from './inventory';
import { INVENTORY_PAGE_SIZE, itemNames, movementsQuery, type ItemName } from './load';

/** Stock changes what storefronts show as available: expire the products' cached pages. */
function stockChanged(productIds: readonly string[]): void {
  for (const productId of new Set(productIds)) expireTags(cacheTags.product(productId));
}

/** Adds or removes stock (or records a count) at one location, with the reason the ledger keeps. */
export const adjustStockAction = defineAction(
  OrgScope.extend(AdjustStockInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<AdjustResultDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.adjustStock.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.movements.map((movement) => movement.productId));
    refresh();
    return result;
  },
  { name: 'inventory.adjustStock' },
);

/** Sets (or, with `null`, removes) a location's own low-stock level for a variant. */
export const setReorderLevelAction = defineAction(
  OrgScope.extend(SetReorderLevelInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<StockLevelDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.setReorderLevel.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'inventory.setReorderLevel' },
);

export interface StockPage {
  readonly levels: StockLevelDto[];
  readonly nextCursor: string | null;
}

/** The next page of stock levels for the filters in `query` (the page's query string). */
export const loadMoreStockAction = defineAction(
  OrgScope.extend({ query: z.string().max(1000), cursor: z.string().min(1).max(500) }),
  async ({ orgSlug, query, cursor }, { orgActor }): AsyncResult<StockPage> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const params = readStockParams(Object.fromEntries(new URLSearchParams(query)));
    const page = await inventory.queries.getStockLevels.execute(
      {
        ...(params.locationId === null ? {} : { locationId: params.locationId }),
        ...(params.search === '' ? {} : { search: params.search }),
        ...(params.lowOnly ? { lowOnly: true } : {}),
        limit: INVENTORY_PAGE_SIZE,
        cursor,
      },
      actor.ctx,
    );
    if (!page.ok) return page;
    return ok({ levels: [...page.value.items], nextCursor: page.value.nextCursor });
  },
  { name: 'inventory.loadMoreStock' },
);

export interface MovementPage {
  readonly movements: MovementDto[];
  readonly nextCursor: string | null;
  readonly names: Record<string, ItemName>;
}

/** The next page of the movements ledger for the filters in `query`. */
export const loadMoreMovementsAction = defineAction(
  OrgScope.extend({ query: z.string().max(1000), cursor: z.string().min(1).max(500) }),
  async ({ orgSlug, query, cursor }, { orgActor, container }): AsyncResult<MovementPage> => {
    const [actor, inventory, scope] = await Promise.all([orgActor(orgSlug), getInventory(), container()]);
    const params = readMovementParams(Object.fromEntries(new URLSearchParams(query)));
    const page = await inventory.queries.getMovements.execute(
      { ...movementsQuery(params, actor.organization.timezone), cursor },
      actor.ctx,
    );
    if (!page.ok) return page;
    const names = await itemNames(scope, actor.ctx, page.value.items.map((movement) => movement.variantId));
    return ok({ movements: [...page.value.items], nextCursor: page.value.nextCursor, names });
  },
  { name: 'inventory.loadMoreMovements' },
);

/** Creates a transfer between two locations (a draft until it is dispatched). */
export const createTransferAction = defineAction(
  OrgScope.extend(CreateTransferInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<TransferDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.createTransfer.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'inventory.createTransfer' },
);

/** Dispatches a draft transfer: stock leaves the source and is in transit to the destination. */
export const dispatchTransferAction = defineAction(
  OrgScope.extend(DispatchTransferInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<TransferDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.dispatchTransfer.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.lines.map((line) => line.productId));
    refresh();
    return result;
  },
  { name: 'inventory.dispatchTransfer' },
);

/** Receives all or part of what is in transit (a receipt id makes a retry harmless). */
export const receiveTransferAction = defineAction(
  OrgScope.extend(ReceiveTransferInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<TransferDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.receiveTransfer.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.lines.map((line) => line.productId));
    refresh();
    return result;
  },
  { name: 'inventory.receiveTransfer' },
);

/** Cancels a draft, or a dispatched transfer (what is still in transit returns to the source). */
export const cancelTransferAction = defineAction(
  OrgScope.extend(CancelTransferInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<TransferDto> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    const result = await inventory.useCases.cancelTransfer.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.lines.map((line) => line.productId));
    refresh();
    return result;
  },
  { name: 'inventory.cancelTransfer' },
);

/** Where a serial number is and what happened to it. */
export const lookupSerialAction = defineAction(
  OrgScope.extend(LookupSerialInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<SerialDto | null> => {
    const [actor, inventory] = await Promise.all([orgActor(orgSlug), getInventory()]);
    return inventory.queries.lookupSerial.execute(input, actor.ctx);
  },
  { name: 'inventory.lookupSerial' },
);

export interface ScanResult {
  readonly variantId: string;
  readonly productId: string;
  readonly name: string;
  readonly sku: string | null;
  readonly unit: string;
  readonly levels: StockLevelDto[];
}

/** A scanned barcode (or SKU): the item and its stock at every location the member can see. */
export const scanStockAction = defineAction(
  OrgScope.extend({ code: z.string().trim().min(1).max(64) }),
  async ({ orgSlug, code }, { orgActor, container }): AsyncResult<ScanResult | null> => {
    const [actor, inventory, scope] = await Promise.all([orgActor(orgSlug), getInventory(), container()]);
    const found = await scope.catalog.lookupByBarcode.execute({ code }, actor.ctx);
    if (!found.ok) return found;
    if (found.value === null) return ok(null);
    const snapshot = found.value;
    const levels = await inventory.queries.getStockLevels.execute(
      { variantIds: [snapshot.variantId], limit: 100 },
      actor.ctx,
    );
    if (!levels.ok) return levels;
    return ok({
      variantId: snapshot.variantId,
      productId: snapshot.productId,
      name: snapshot.displayName,
      sku: snapshot.sku,
      unit: snapshot.unit,
      levels: [...levels.value.items],
    });
  },
  { name: 'inventory.scanStock' },
);

export interface VariantOption {
  readonly variantId: string;
  readonly productId: string;
  readonly label: string;
  readonly sku: string | null;
  readonly unit: string;
}

/** Variants matching a search (name, SKU or barcode), for picking transfer lines. */
export const searchVariantsAction = defineAction(
  OrgScope.extend({ query: z.string().trim().min(1).max(200) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<VariantOption[]> => {
    const [actor, scope] = await Promise.all([orgActor(orgSlug), container()]);
    const hits = await scope.catalog.searchProducts.execute({ query, limit: 20 }, actor.ctx);
    if (!hits.ok) return hits;
    return ok(
      hits.value.map((hit) => ({
        variantId: hit.variantId,
        productId: hit.productId,
        label: hit.variantName ? `${hit.name} · ${hit.variantName}` : hit.name,
        sku: hit.sku,
        unit: hit.unit,
      })),
    );
  },
  { name: 'inventory.searchVariants' },
);
