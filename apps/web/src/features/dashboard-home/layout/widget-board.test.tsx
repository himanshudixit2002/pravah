import { type WidgetLayoutDto } from '@pravah/reporting';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { WidgetBoard, type WidgetBoardProps } from './widget-board';

const LAYOUT: WidgetLayoutDto = {
  items: [
    { widgetId: 'kpi_cards', x: 0, y: 0, w: 12, h: 2 },
    { widgetId: 'sales_trend', x: 0, y: 2, w: 8, h: 4 },
    { widgetId: 'tasks_alerts', x: 8, y: 2, w: 4, h: 4 },
    { widgetId: 'insights', x: 0, y: 6, w: 6, h: 3 },
  ],
  version: 3,
  isDefault: false,
  updatedAt: '2026-10-26T06:30:00.000Z',
};

function setup() {
  const onSave = vi.fn<WidgetBoardProps['onSave']>(async ({ items }) => ({
    ok: true as const,
    data: { ...LAYOUT, items, version: 4 },
  }));
  const onReset = vi.fn<WidgetBoardProps['onReset']>();
  renderWithIntl(
    <WidgetBoard
      layout={LAYOUT}
      widgets={{
        kpi_cards: <p>KPI widget</p>,
        sales_trend: <p>Trend widget</p>,
        tasks_alerts: <p>Tasks widget</p>,
      }}
      onSave={onSave}
      onReset={onReset}
    />,
  );
  return { onSave, user: userEvent.setup() };
}

describe('WidgetBoard', () => {
  it('renders the visible widgets in the saved order', () => {
    setup();
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual([
      'Key figures',
      'Sales trend',
      'Tasks and alerts',
    ]);
  });

  it('saves a reordered layout, packed into the grid, with the version it loaded', async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Rearrange' }));
    await user.click(screen.getByRole('button', { name: 'Move Tasks and alerts up' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      expectedVersion: 3,
      items: [
        { widgetId: 'kpi_cards', x: 0, y: 0, w: 12, h: 2 },
        { widgetId: 'tasks_alerts', x: 0, y: 2, w: 4, h: 4 },
        { widgetId: 'sales_trend', x: 4, y: 2, w: 8, h: 4 },
        { widgetId: 'insights', x: 0, y: 6, w: 6, h: 3 },
      ],
    });
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual([
      'Key figures',
      'Tasks and alerts',
      'Sales trend',
    ]);
  });

  it('does not save when nothing moved', async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Rearrange' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Rearrange' })).toBeInTheDocument();
  });
});
