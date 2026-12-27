import { DEFAULT_LAYOUT, validateLayout, type WidgetId } from '@pravah/reporting';
import { describe, expect, it } from 'vitest';
import { moveWidget, orderOf, packLayout, withHidden } from './pack';

const sizes = new Map(DEFAULT_LAYOUT.map((item) => [item.widgetId, { w: item.w, h: item.h }]));

describe('packLayout', () => {
  it('reproduces the default layout from its own order', () => {
    expect(packLayout(orderOf(DEFAULT_LAYOUT), sizes)).toEqual(
      [...DEFAULT_LAYOUT].sort((a, b) => a.y - b.y || a.x - b.x),
    );
  });

  it('packs any reordering into a layout reporting accepts', () => {
    const order = orderOf(DEFAULT_LAYOUT).reverse();
    const packed = packLayout(order, sizes);
    expect(packed.map((item) => item.widgetId)).toEqual(order);
    expect(validateLayout(packed).ok).toBe(true);
  });

  it('wraps to a new row below the tallest widget of the row', () => {
    const packed = packLayout(['tasks_alerts', 'sales_trend', 'kpi_cards'], sizes);
    expect(packed).toEqual([
      { widgetId: 'tasks_alerts', x: 0, y: 0, w: 4, h: 4 },
      { widgetId: 'sales_trend', x: 4, y: 0, w: 8, h: 4 },
      { widgetId: 'kpi_cards', x: 0, y: 4, w: 12, h: 2 },
    ]);
  });
});

describe('moveWidget and withHidden', () => {
  const order: WidgetId[] = ['kpi_cards', 'sales_trend', 'tasks_alerts'];

  it('moves a widget one place and ignores moves past the ends', () => {
    expect(moveWidget(order, 'tasks_alerts', -1)).toEqual(['kpi_cards', 'tasks_alerts', 'sales_trend']);
    expect(moveWidget(order, 'kpi_cards', -1)).toEqual(order);
    expect(moveWidget(order, 'tasks_alerts', 1)).toEqual(order);
  });

  it('keeps hidden widgets after the visible ones', () => {
    expect(withHidden(['sales_trend', 'kpi_cards'], ['kpi_cards', 'insights', 'sales_trend', 'low_stock'])).toEqual([
      'sales_trend',
      'kpi_cards',
      'insights',
      'low_stock',
    ]);
  });
});
