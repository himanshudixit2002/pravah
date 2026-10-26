import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { ReportingErrors } from './errors';

/** Dashboard home is a 12-column grid; rows are unbounded but capped to keep layouts sane. */
export const GRID_COLUMNS = 12;
export const GRID_MAX_ROWS = 64;
export const MAX_WIDGET_HEIGHT = 12;
export const MAX_WIDGETS = 16;

interface Size {
  readonly w: number;
  readonly h: number;
}

/** Every widget the dashboard can show. */
export const WIDGET_IDS = [
  'kpi_cards',
  'sales_trend',
  'tasks_alerts',
  'top_products',
  'top_customers',
  'low_stock',
  'active_campaigns',
  'upcoming_draws',
  'insights',
  'onboarding_checklist',
  'receivables_aging',
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];

/** The smallest readable size of each widget. */
export const WIDGET_CATALOG: Readonly<Record<WidgetId, { readonly min: Size }>> = {
  kpi_cards: { min: { w: 6, h: 2 } },
  sales_trend: { min: { w: 4, h: 3 } },
  tasks_alerts: { min: { w: 3, h: 3 } },
  top_products: { min: { w: 3, h: 3 } },
  top_customers: { min: { w: 3, h: 3 } },
  low_stock: { min: { w: 3, h: 3 } },
  active_campaigns: { min: { w: 3, h: 3 } },
  upcoming_draws: { min: { w: 3, h: 3 } },
  insights: { min: { w: 3, h: 2 } },
  onboarding_checklist: { min: { w: 3, h: 2 } },
  receivables_aging: { min: { w: 3, h: 2 } },
};

export function isWidgetId(value: unknown): value is WidgetId {
  return WIDGET_IDS.some((id) => id === value);
}

export interface WidgetPlacement {
  readonly widgetId: WidgetId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const LAYOUT_PROBLEMS = [
  'empty',
  'too_many',
  'unknown_widget',
  'duplicate_widget',
  'not_integer',
  'out_of_bounds',
  'too_small',
  'overlap',
] as const;
export type LayoutProblem = (typeof LAYOUT_PROBLEMS)[number];

function invalid(reason: LayoutProblem, widgetId?: string): DomainError {
  return ReportingErrors.WidgetLayoutInvalid(
    widgetId === undefined ? { reason } : { reason, widgetId },
  );
}

function overlaps(a: WidgetPlacement, b: WidgetPlacement): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

interface PlacementInput {
  readonly widgetId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function toPlacement(item: PlacementInput): Result<WidgetPlacement, DomainError> {
  const { widgetId, x, y, w, h } = item;
  if (!isWidgetId(widgetId)) return err(invalid('unknown_widget', widgetId));
  if (![x, y, w, h].every((n) => Number.isInteger(n))) return err(invalid('not_integer', widgetId));
  const min = WIDGET_CATALOG[widgetId].min;
  if (w < min.w || h < min.h) return err(invalid('too_small', widgetId));
  const inBounds =
    x >= 0 && y >= 0 && x + w <= GRID_COLUMNS && h <= MAX_WIDGET_HEIGHT && y + h <= GRID_MAX_ROWS;
  return inBounds ? ok({ widgetId, x, y, w, h }) : err(invalid('out_of_bounds', widgetId));
}

/**
 * Validates a layout: known widgets, each at most once, inside the grid, at least their minimum
 * size and never on top of each other. Returns the placements in reading order (row, column).
 */
export function validateLayout(
  items: readonly PlacementInput[],
): Result<readonly WidgetPlacement[], DomainError> {
  if (items.length === 0) return err(invalid('empty'));
  if (items.length > MAX_WIDGETS) return err(invalid('too_many'));
  const placements: WidgetPlacement[] = [];
  for (const item of items) {
    const placement = toPlacement(item);
    if (!placement.ok) return placement;
    const { widgetId } = placement.value;
    if (placements.some((other) => other.widgetId === widgetId)) {
      return err(invalid('duplicate_widget', widgetId));
    }
    if (placements.some((other) => overlaps(other, placement.value))) {
      return err(invalid('overlap', widgetId));
    }
    placements.push(placement.value);
  }
  return ok([...placements].sort((a, b) => a.y - b.y || a.x - b.x));
}

/** What a new user sees before rearranging anything. */
export const DEFAULT_LAYOUT: readonly WidgetPlacement[] = [
  { widgetId: 'kpi_cards', x: 0, y: 0, w: 12, h: 2 },
  { widgetId: 'sales_trend', x: 0, y: 2, w: 8, h: 4 },
  { widgetId: 'tasks_alerts', x: 8, y: 2, w: 4, h: 4 },
  { widgetId: 'top_products', x: 0, y: 6, w: 6, h: 4 },
  { widgetId: 'top_customers', x: 6, y: 6, w: 6, h: 4 },
  { widgetId: 'low_stock', x: 0, y: 10, w: 4, h: 4 },
  { widgetId: 'active_campaigns', x: 4, y: 10, w: 4, h: 4 },
  { widgetId: 'upcoming_draws', x: 8, y: 10, w: 4, h: 4 },
  { widgetId: 'insights', x: 0, y: 14, w: 6, h: 3 },
  { widgetId: 'onboarding_checklist', x: 6, y: 14, w: 6, h: 3 },
];

/** One user's saved arrangement for one organization (optimistic concurrency on `version`). */
export interface DashboardLayout {
  readonly userId: UserId;
  readonly organizationId: OrganizationId;
  readonly items: readonly WidgetPlacement[];
  /** 0 for the default layout that was never saved. */
  readonly version: number;
  readonly updatedAt: Date | null;
}

export function defaultDashboardLayout(
  userId: UserId,
  organizationId: OrganizationId,
): DashboardLayout {
  return { userId, organizationId, items: DEFAULT_LAYOUT, version: 0, updatedAt: null };
}
