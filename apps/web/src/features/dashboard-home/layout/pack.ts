import type { WidgetId, WidgetPlacement } from '@pravah/reporting';

/**
 * Rearranging widgets is a reorder: the dashboard keeps every widget's size and packs them left to
 * right into reporting's 12-column grid, starting a new row when the next one does not fit. The
 * result never overlaps, so reporting's `validateLayout` accepts it.
 */
/** Reporting's grid width (`GRID_COLUMNS`), kept here so client code imports no module runtime. */
export const GRID_COLUMNS = 12;

export interface WidgetSize {
  readonly w: number;
  readonly h: number;
}

/** Reading order: row by row, left to right. */
export function orderOf(items: readonly WidgetPlacement[]): WidgetId[] {
  return [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((item) => item.widgetId);
}

export function packLayout(
  order: readonly WidgetId[],
  sizes: ReadonlyMap<WidgetId, WidgetSize>,
): WidgetPlacement[] {
  const placements: WidgetPlacement[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const widgetId of order) {
    const size = sizes.get(widgetId);
    if (!size) continue;
    const w = Math.min(Math.max(size.w, 1), GRID_COLUMNS);
    if (x + w > GRID_COLUMNS) {
      y += rowHeight;
      x = 0;
      rowHeight = 0;
    }
    placements.push({ widgetId, x, y, w, h: size.h });
    x += w;
    rowHeight = Math.max(rowHeight, size.h);
  }
  return placements;
}

/** Moves one widget up (-1) or down (+1) in the order; out-of-range moves change nothing. */
export function moveWidget(order: readonly WidgetId[], widgetId: WidgetId, delta: -1 | 1): WidgetId[] {
  const from = order.indexOf(widgetId);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, widgetId);
  return next;
}

/**
 * The full order to save: the visible widgets in their new order, then any hidden ones (no
 * permission right now, or the finished onboarding checklist) in their previous order.
 */
export function withHidden(visibleOrder: readonly WidgetId[], previous: readonly WidgetId[]): WidgetId[] {
  const visible = new Set(visibleOrder);
  return [...visibleOrder, ...previous.filter((id) => !visible.has(id))];
}
