'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import type { WidgetId, WidgetLayoutDto } from '@pravah/reporting';
import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { ArrowDown, ArrowUp, GripVertical, LayoutDashboard, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState, useTransition, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/actions/action-result';
import { cn } from '@/lib/cn';
import { moveWidget, orderOf, packLayout, withHidden, type WidgetSize } from './pack';

/** Static class names per width so Tailwind keeps them (12-column grid on large screens). */
const SPAN: Readonly<Record<number, string>> = {
  1: 'lg:col-span-1',
  2: 'lg:col-span-2',
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  5: 'lg:col-span-5',
  6: 'lg:col-span-6',
  7: 'lg:col-span-7',
  8: 'lg:col-span-8',
  9: 'lg:col-span-9',
  10: 'lg:col-span-10',
  11: 'lg:col-span-11',
  12: 'lg:col-span-12',
};

export interface WidgetBoardProps {
  readonly layout: WidgetLayoutDto;
  /** Rendered widgets; ids without an entry are hidden now but keep their place in the layout. */
  readonly widgets: Readonly<Partial<Record<WidgetId, ReactNode>>>;
  readonly onSave: (input: {
    readonly items: ReturnType<typeof packLayout>;
    readonly expectedVersion: number;
  }) => Promise<ActionResult<WidgetLayoutDto>>;
  readonly onReset: () => Promise<ActionResult<WidgetLayoutDto>>;
}

function SortableWidget({
  id,
  span,
  editing,
  index,
  count,
  title,
  onMove,
  children,
}: {
  readonly id: WidgetId;
  readonly span: number;
  readonly editing: boolean;
  readonly index: number;
  readonly count: number;
  readonly title: string;
  readonly onMove: (delta: -1 | 1) => void;
  readonly children: ReactNode;
}) {
  const t = useTranslations('dashboard.home.layout');
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id, disabled: !editing });
  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={cn(
        'relative min-w-0',
        SPAN[span] ?? 'lg:col-span-12',
        editing && 'rounded-xl ring-2 ring-dashed ring-primary/40 ring-offset-4 ring-offset-background',
        isDragging && 'z-10 opacity-80',
      )}
    >
      {editing ? (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-muted px-2 py-1">
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="flex cursor-grab items-center gap-2 rounded px-1 py-1 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
            aria-label={t('drag', { widget: title })}
            {...attributes}
            {...listeners}
          >
            <GripVertical aria-hidden="true" className="size-4" />
            {title}
          </button>
          <span className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('moveUp', { widget: title })}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('moveDown', { widget: title })}
              disabled={index === count - 1}
              onClick={() => onMove(1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </span>
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * The rearrangeable dashboard: drag widgets by their handle (pointer or keyboard through dnd-kit)
 * or use the move buttons, then save. The new order is packed into reporting's grid with every
 * widget's size kept, and saved per member with the layout's version.
 */
export function WidgetBoard({ layout, widgets, onSave, onReset }: WidgetBoardProps) {
  const t = useTranslations('dashboard.home.layout');
  const tWidgets = useTranslations('dashboard.home.widgets');
  const [saved, setSaved] = useState(layout);
  const current = saved.version >= layout.version ? saved : layout;
  const sizes = useMemo(
    () => new Map<WidgetId, WidgetSize>(current.items.map((item) => [item.widgetId, { w: item.w, h: item.h }])),
    [current],
  );
  const savedOrder = useMemo(() => orderOf(current.items), [current]);
  const visibleSaved = savedOrder.filter((id) => widgets[id] !== undefined);
  const [draft, setDraft] = useState<WidgetId[] | null>(null);
  const [pending, startTransition] = useTransition();
  const order = draft ?? visibleSaved;
  const editing = draft !== null;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id || draft === null) return;
    const from = draft.indexOf(active.id as WidgetId);
    const to = draft.indexOf(over.id as WidgetId);
    if (from !== -1 && to !== -1) setDraft(arrayMove(draft, from, to));
  };

  const finish = () => {
    const next = draft;
    if (next === null) return;
    if (next.join() === visibleSaved.join()) {
      setDraft(null);
      return;
    }
    startTransition(async () => {
      const result = await onSave({
        items: packLayout(withHidden(next, savedOrder), sizes),
        expectedVersion: current.version,
      });
      if (result.ok) {
        setSaved(result.data);
        setDraft(null);
        toast.success(t('saved'));
      } else {
        toast.error(result.error.message);
      }
    });
  };

  const reset = () =>
    startTransition(async () => {
      const result = await onReset();
      if (result.ok) {
        setSaved(result.data);
        setDraft(null);
        toast.success(t('resetDone'));
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap justify-end gap-2">
        {editing ? (
          <>
            <Button variant="ghost" size="sm" leadingIcon={<RotateCcw />} onClick={reset} disabled={pending || current.isDefault}>
              {t('reset')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDraft(null)} disabled={pending}>
              {t('cancel')}
            </Button>
            <Button size="sm" loading={pending} onClick={finish}>
              {t('done')}
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" leadingIcon={<LayoutDashboard />} onClick={() => setDraft(visibleSaved)}>
            {t('edit')}
          </Button>
        )}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid gap-6 lg:grid-cols-12">
            {order.map((id, index) => (
              <SortableWidget
                key={id}
                id={id}
                span={sizes.get(id)?.w ?? 12}
                editing={editing}
                index={index}
                count={order.length}
                title={tWidgets(id)}
                onMove={(delta) => setDraft(moveWidget(order, id, delta))}
              >
                {widgets[id]}
              </SortableWidget>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
