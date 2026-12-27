'use client';

import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Button } from '@pravah/ui-web/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { toast } from '@pravah/ui-web/components/toaster';
import { ChevronRight, FolderPlus, FolderTree, GripVertical, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { startTransition, useOptimistic, useState } from 'react';
import { moveCategoryAction } from '../server/category-actions';
import { CategoryDialogs, type CategoryDialogState } from './category-dialogs';
import {
  MAX_CATEGORY_DEPTH,
  buildCategoryTree,
  checkMove,
  flattenTree,
  type CategoryOption,
  type FlatCategory,
} from './category-tree';
import { moveLocally } from './move-locally';

const ROOT_DROP = 'root';

export interface CategoryTreeEditorProps {
  readonly orgSlug: string;
  readonly categories: readonly CategoryOption[];
  readonly canManage: boolean;
}

interface RowProps {
  readonly item: FlatCategory;
  readonly collapsed: boolean;
  readonly canManage: boolean;
  /** While dragging: whether this row accepts the dragged category. */
  readonly dropAllowed: boolean | null;
  readonly onToggle: () => void;
  readonly onAction: (state: CategoryDialogState) => void;
}

function CategoryRow({ item, collapsed, canManage, dropAllowed, onToggle, onAction }: RowProps) {
  const t = useTranslations('dashboard.catalog.categories');
  const { node, level, hasChildren } = item;
  const {
    setNodeRef: setDragRef,
    listeners,
    attributes,
    transform,
    isDragging,
  } = useDraggable({ id: node.id, disabled: !canManage });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: node.id,
    disabled: dropAllowed !== true,
  });
  const atMaxDepth = node.depth >= MAX_CATEGORY_DEPTH;
  return (
    <li
      ref={setDropRef}
      className={`rounded-lg ${isOver ? 'bg-primary/10 ring-2 ring-primary' : ''} ${
        dropAllowed === false ? 'opacity-50' : ''
      }`}
    >
      <div
        ref={setDragRef}
        style={{
          paddingLeft: `${(level - 1) * 1.5}rem`,
          transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        }}
        className={`flex min-h-11 items-center gap-1 rounded-lg px-1 hover:bg-muted/60 ${isDragging ? 'relative z-10 bg-card shadow-lg' : ''}`}
      >
        {canManage ? (
          <span
            {...listeners}
            {...attributes}
            tabIndex={-1}
            aria-hidden="true"
            className="flex size-8 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </span>
        ) : null}
        {hasChildren ? (
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            label={collapsed ? t('expand', { name: node.name }) : t('collapse', { name: node.name })}
            aria-expanded={!collapsed}
            onClick={onToggle}
          >
            <ChevronRight className={`transition-transform ${collapsed ? '' : 'rotate-90'}`} />
          </IconButton>
        ) : (
          <span className="size-8" aria-hidden="true" />
        )}
        <span className="flex-1 truncate font-medium">{node.name}</span>
        {canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton type="button" variant="ghost" size="sm" label={t('actionsFor', { name: node.name })}>
                <MoreHorizontal />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={atMaxDepth}
                onSelect={() => onAction({ kind: 'create', parent: node })}
              >
                {atMaxDepth ? t('maxDepth') : t('addChild')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction({ kind: 'rename', category: node })}>
                {t('rename')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction({ kind: 'move', category: node })}>
                {t('moveTo')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() => onAction({ kind: 'delete', category: node })}
              >
                {t('delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </li>
  );
}

function RootDropZone({ active, allowed }: { readonly active: boolean; readonly allowed: boolean }) {
  const t = useTranslations('dashboard.catalog.categories');
 const { setNodeRef, isOver } = useDroppable({ id: ROOT_DROP, disabled: !allowed });
  if (!active) return null;
  return (
    <div
      ref={setNodeRef}
      className={`rounded-lg border-2 border-dashed p-3 text-center text-sm ${
        isOver ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground'
      } ${allowed ? '' : 'opacity-50'}`}
    >
      {t('dropToRoot')}
    </div>
  );
}

/**
 * The category tree (at most four levels): drag a category onto another to move it there (or onto
 * "top level"), or use its menu to add a subcategory, rename, move or delete it. Moves show at once
 * and roll back if the server refuses them.
 */
export function CategoryTreeEditor({ orgSlug, categories, canManage }: CategoryTreeEditorProps) {
  const t = useTranslations('dashboard.catalog.categories');
  const [optimistic, applyMove] = useOptimistic(
    categories,
    (state: readonly CategoryOption[], move: { id: string; parentId: string | null }) =>
      moveLocally(state, move.id, move.parentId),
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<CategoryDialogState | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const rows = flattenTree(buildCategoryTree(optimistic), collapsed);

  const move = (category: CategoryOption, parentId: string | null) => {
    const check = checkMove(optimistic, category.id, parentId);
    if (check === 'unchanged') return;
    if (check !== 'ok') {
      toast.error(check === 'too-deep' ? t('tooDeep') : t('cycle'));
      return;
    }
    startTransition(async () => {
      applyMove({ id: category.id, parentId });
      const result = await moveCategoryAction({ orgSlug, categoryId: category.id, newParentId: parentId });
      if (!result.ok) toast.error(result.error.message);
      else toast.success(t('moved', { name: category.name }));
    });
  };

  const onDragStart = ({ active }: DragStartEvent) => setDragging(String(active.id));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const category = optimistic.find((candidate) => candidate.id === active.id);
    if (!category) return;
    move(category, over.id === ROOT_DROP ? null : String(over.id));
  };
  const allowedFor = (targetId: string | null): boolean | null =>
    dragging === null ? null : checkMove(optimistic, dragging, targetId) === 'ok';

  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <div>
          <Button type="button" leadingIcon={<FolderPlus />} onClick={() => setDialog({ kind: 'create', parent: null })}>
            {t('new')}
          </Button>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          icon={<FolderTree />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            canManage ? (
              <Button type="button" onClick={() => setDialog({ kind: 'create', parent: null })}>
                {t('new')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragging(null)}
        >
          <RootDropZone active={dragging !== null} allowed={allowedFor(null) === true} />
          <ul aria-label={t('treeLabel')} className="flex flex-col gap-0.5 rounded-xl border border-border bg-card p-2">
            {rows.map((item) => (
              <CategoryRow
                key={item.node.id}
                item={item}
                collapsed={collapsed.has(item.node.id)}
                canManage={canManage}
                dropAllowed={item.node.id === dragging ? null : allowedFor(item.node.id)}
                onToggle={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(item.node.id)) next.delete(item.node.id);
                    else next.add(item.node.id);
                    return next;
                  })
                }
                onAction={setDialog}
              />
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t('dragHint', { depth: MAX_CATEGORY_DEPTH })}</p>
        </DndContext>
      )}
      <CategoryDialogs
        orgSlug={orgSlug}
        categories={optimistic}
        state={dialog}
        onClose={() => setDialog(null)}
        onMove={move}
      />
    </div>
  );
}
