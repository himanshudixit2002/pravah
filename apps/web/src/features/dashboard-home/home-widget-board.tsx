'use client';

import type { WidgetId, WidgetLayoutDto } from '@pravah/reporting';
import type { ReactNode } from 'react';
import { resetWidgetLayout, saveWidgetLayout } from './actions';
import { WidgetBoard } from './layout/widget-board';

/** The widget board wired to the member's layout actions. */
export function HomeWidgetBoard({
  orgSlug,
  layout,
  widgets,
}: {
  readonly orgSlug: string;
  readonly layout: WidgetLayoutDto;
  readonly widgets: Readonly<Partial<Record<WidgetId, ReactNode>>>;
}) {
  return (
    <WidgetBoard
      layout={layout}
      widgets={widgets}
      onSave={(input) => saveWidgetLayout({ orgSlug, input: { items: [...input.items], expectedVersion: input.expectedVersion } })}
      onReset={() => resetWidgetLayout({ orgSlug })}
    />
  );
}
