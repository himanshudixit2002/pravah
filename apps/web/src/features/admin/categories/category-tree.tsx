'use client';

import { type CategoryNodeDto } from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { ArrowDown, ArrowUp, FolderTree, Pencil, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { startTransition, useOptimistic, useState } from 'react';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { cn } from '@/lib/cn';
import {
  canHaveChildren,
  moveSibling,
  reorderTree,
  type MoveDirection,
} from '../model/category-tree';
import { reorderCategories } from '../server/actions/categories';
import { useAdminAction } from '../shared/use-admin-action';
import { CategoryDialog, type CategoryDialogTarget } from './category-dialog';

interface Reorder {
  readonly parentKey: string | null;
  readonly orderedKeys: readonly string[];
}

/**
 * The category taxonomy as a nested list: add top-level categories or subcategories (three levels
 * at most), edit names, icon and visibility, and move a category up or down among its siblings.
 * Moves show at once and are saved in the background; a failed save puts the order back.
 */
export function CategoryTree({ nodes }: { readonly nodes: readonly CategoryNodeDto[] }) {
  const t = useTranslations('admin.categories');
  const locale = useLocale();
  const [dialog, setDialog] = useState<CategoryDialogTarget | null>(null);
  const [tree, applyReorder] = useOptimistic(
    nodes,
    (current: readonly CategoryNodeDto[], reorder: Reorder) =>
      reorderTree(current, reorder.parentKey, reorder.orderedKeys),
  );
  const { run } = useAdminAction();
  const nameOf = (node: CategoryNodeDto) => (locale.startsWith('hi') ? node.nameHi : node.nameEn);
  const otherName = (node: CategoryNodeDto) => (locale.startsWith('hi') ? node.nameEn : node.nameHi);

  const move = (
    parentKey: string | null,
    siblings: readonly CategoryNodeDto[],
    key: string,
    direction: MoveDirection,
  ) => {
    const orderedKeys = moveSibling(
      siblings.map((node) => node.key),
      key,
      direction,
    );
    if (!orderedKeys) return;
    startTransition(async () => {
      applyReorder({ parentKey, orderedKeys });
      await run(() => reorderCategories({ parentKey, orderedKeys }), { success: t('reordered') });
    });
  };

  const renderLevel = (level: readonly CategoryNodeDto[], depth: number, parentKey: string | null) => (
    <ul className={cn('grid gap-1', depth > 1 && 'ml-4 border-l border-border pl-3 sm:ml-6 sm:pl-4')}>
      {level.map((node, index) => (
        <li key={node.key} className="grid gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <div className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{nameOf(node)}</span>
                <span className="text-sm text-muted-foreground" lang={locale.startsWith('hi') ? 'en' : 'hi'}>
                  {otherName(node)}
                </span>
                {node.isActive ? null : (
                  <Badge variant="secondary" size="sm">
                    {t('hidden')}
                  </Badge>
                )}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {node.key}
                {node.icon ? ` · ${node.icon}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                label={t('moveUp', { name: nameOf(node) })}
                size="sm"
                disabled={index === 0}
                onClick={() => move(parentKey, level, node.key, 'up')}
              >
                <ArrowUp aria-hidden="true" />
              </IconButton>
              <IconButton
                label={t('moveDown', { name: nameOf(node) })}
                size="sm"
                disabled={index === level.length - 1}
                onClick={() => move(parentKey, level, node.key, 'down')}
              >
                <ArrowDown aria-hidden="true" />
              </IconButton>
              {canHaveChildren(depth) ? (
                <IconButton
                  label={t('addChild', { name: nameOf(node) })}
                  size="sm"
                  onClick={() => setDialog({ mode: 'create', parentKey: node.key })}
                >
                  <Plus aria-hidden="true" />
                </IconButton>
              ) : null}
              <IconButton
                label={t('edit', { name: nameOf(node) })}
                size="sm"
                onClick={() => setDialog({ mode: 'edit', key: node.key })}
              >
                <Pencil aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          {node.children.length > 0 ? renderLevel(node.children, depth + 1, node.key) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('maxDepth')}</p>
        <Button leadingIcon={<Plus />} onClick={() => setDialog({ mode: 'create', parentKey: null })}>
          {t('add')}
        </Button>
      </div>
      {tree.length === 0 ? (
        <EmptyPageState icon={<FolderTree />} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <section aria-label={t('treeLabel')}>{renderLevel(tree, 1, null)}</section>
      )}
      <CategoryDialog nodes={nodes} target={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
