import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  MAX_WIDGETS,
  WIDGET_IDS,
  defaultDashboardLayout,
  isWidgetId,
  validateLayout,
} from './widget-layout';
import { ORG_A } from './testing/fixtures';
import { asId, type UserId } from '@pravah/kernel';

const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;

function problem(items: Parameters<typeof validateLayout>[0]): unknown {
  const result = validateLayout(items);
  return result.ok ? null : result.error.details.reason;
}

describe('validateLayout', () => {
  it('accepts the default layout and sorts placements in reading order', () => {
    expect(validateLayout(DEFAULT_LAYOUT).ok).toBe(true);
    const sorted = validateLayout([
      { widgetId: 'low_stock', x: 6, y: 4, w: 6, h: 3 },
      { widgetId: 'kpi_cards', x: 0, y: 0, w: 12, h: 2 },
      { widgetId: 'insights', x: 0, y: 4, w: 6, h: 3 },
    ]);
    expect(sorted.ok && sorted.value.map((p) => p.widgetId)).toEqual([
      'kpi_cards',
      'insights',
      'low_stock',
    ]);
  });

  it.each([
    ['empty', []],
    ['unknown_widget', [{ widgetId: 'weather', x: 0, y: 0, w: 4, h: 4 }]],
    [
      'duplicate_widget',
      [
        { widgetId: 'low_stock', x: 0, y: 0, w: 4, h: 4 },
        { widgetId: 'low_stock', x: 4, y: 0, w: 4, h: 4 },
      ],
    ],
    ['not_integer', [{ widgetId: 'low_stock', x: 0.5, y: 0, w: 4, h: 4 }]],
    ['too_small', [{ widgetId: 'kpi_cards', x: 0, y: 0, w: 4, h: 2 }]],
    ['out_of_bounds', [{ widgetId: 'low_stock', x: 10, y: 0, w: 4, h: 4 }]],
    ['out_of_bounds', [{ widgetId: 'low_stock', x: 0, y: -1, w: 4, h: 4 }]],
    ['out_of_bounds', [{ widgetId: 'low_stock', x: 0, y: 0, w: 4, h: 13 }]],
    ['out_of_bounds', [{ widgetId: 'low_stock', x: 0, y: 60, w: 4, h: 5 }]],
    [
      'overlap',
      [
        { widgetId: 'low_stock', x: 0, y: 0, w: 4, h: 4 },
        { widgetId: 'insights', x: 3, y: 3, w: 4, h: 4 },
      ],
    ],
  ] as const)('rejects %s', (reason, items) => {
    expect(problem(items)).toBe(reason);
  });

  it('caps the number of widgets', () => {
    const many = Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => ({
      widgetId: 'insights',
      x: 0,
      y: i * 2,
      w: 3,
      h: 2,
    }));
    expect(problem(many)).toBe('too_many');
  });

  it('allows touching but not overlapping widgets', () => {
    expect(
      validateLayout([
        { widgetId: 'low_stock', x: 0, y: 0, w: 4, h: 4 },
        { widgetId: 'insights', x: 4, y: 0, w: 4, h: 4 },
        { widgetId: 'top_products', x: 0, y: 4, w: 4, h: 4 },
      ]).ok,
    ).toBe(true);
  });
});

describe('catalog and defaults', () => {
  it('knows its widgets and builds an unsaved default', () => {
    expect(WIDGET_IDS).toContain('sales_trend');
    expect(isWidgetId('sales_trend')).toBe(true);
    expect(isWidgetId('toString')).toBe(false);
    expect(defaultDashboardLayout(USER, ORG_A)).toMatchObject({
      version: 0,
      updatedAt: null,
      items: DEFAULT_LAYOUT,
    });
  });
});
