'use client';

import { useDndContext, useDraggable, useDroppable } from '@dnd-kit/core';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Copy,
  EllipsisVertical,
  GripVertical,
  OctagonX,
  Plus,
  Trash,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { findAction as findActionEntry, findCondition as findConditionEntry, type BuilderCatalog } from '../model/catalog';
import { accepts, decodeSource, encodeSource, encodeZone, type DragSource, type DropZone } from '../model/drop';
import {
  isGroup,
  type ActionBlock,
  type ConditionNode,
  type RuleBlock,
  type RulesModel,
} from '../model/tree';
import { type BuilderIssue } from '../model/validate';
import { type BuilderText } from './use-builder-text';
import { actionMeta, conditionMeta } from './vocabulary';

export interface CanvasProps {
  readonly model: RulesModel;
  readonly selectedId: string | null;
  readonly issues: readonly BuilderIssue[];
  readonly catalog: BuilderCatalog;
  readonly text: BuilderText;
  readonly readOnly: boolean;
  readonly onSelect: (id: string) => void;
  readonly onAddRule: () => void;
  readonly onDuplicateRule: (ruleBlockId: string) => void;
  readonly onRemoveRule: (ruleBlockId: string) => void;
  readonly onMoveRule: (ruleBlockId: string, toIndex: number) => void;
}

interface NodeContext {
  readonly selectedId: string | null;
  readonly issues: readonly BuilderIssue[];
  readonly catalog: BuilderCatalog;
  readonly text: BuilderText;
  readonly readOnly: boolean;
  readonly onSelect: (id: string) => void;
}

function useActiveSource(): DragSource | null {
  const { active } = useDndContext();
  return active ? decodeSource(active.id) : null;
}

function hasIssues(issues: readonly BuilderIssue[], id: string): boolean {
  return issues.some((issue) => issue.nodeId === id);
}

/** A drop target between blocks: hidden until a block that fits is being dragged. */
function DropSlot({ zone, label, empty = false }: { readonly zone: DropZone; readonly label: string; readonly empty?: boolean }) {
  const source = useActiveSource();
  const fits = source !== null && accepts(zone, source);
  const { setNodeRef, isOver } = useDroppable({ id: encodeZone(zone), disabled: !fits && !empty });
  if (empty) {
    return (
      <div
        ref={setNodeRef}
        className={cn(
          'flex min-h-14 items-center justify-center rounded-lg border-2 border-dashed px-3 text-center text-sm text-muted-foreground transition-colors',
          fits && 'border-primary/50 bg-primary/5',
          isOver && fits && 'border-primary bg-primary/10 text-foreground',
        )}
      >
        {label}
      </div>
    );
  }
  return (
    <div
      ref={setNodeRef}
      aria-hidden={!fits}
      className={cn(
        'rounded transition-all',
        fits ? 'my-1 h-3 border border-dashed border-primary/40' : 'h-1',
        isOver && fits && 'h-8 border-primary bg-primary/10',
      )}
    >
      {isOver && fits ? <span className="sr-only">{label}</span> : null}
    </div>
  );
}

function DragHandle({ source, label, disabled }: { readonly source: DragSource; readonly label: string; readonly disabled: boolean }) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: encodeSource(source), disabled });
  return (
    <span
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      aria-label={label}
      className={cn(
        'flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        disabled && 'cursor-default opacity-40',
      )}
    >
      <GripVertical aria-hidden="true" className="size-4" />
    </span>
  );
}

function SelectButton({
  id,
  ctx,
  children,
  className,
}: {
  readonly id: string;
  readonly ctx: NodeContext;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={ctx.selectedId === id}
      onClick={() => ctx.onSelect(id)}
      className={cn(
        'min-w-0 flex-1 rounded text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        className,
      )}
    >
      {children}
    </button>
  );
}

function IssueDot({ ctx, id }: { readonly ctx: NodeContext; readonly id: string }) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  if (!hasIssues(ctx.issues, id)) return null;
  return <CircleAlert role="img" aria-label={t('hasIssues')} className="size-4 shrink-0 text-destructive" />;
}

function LeafView({ node, ctx }: { readonly node: Extract<ConditionNode, { kind: 'leaf' }>; readonly ctx: NodeContext }) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  const entry = findConditionEntry(ctx.catalog, node.type);
  const Icon = conditionMeta(node.type).icon;
  const label = ctx.text.conditionLabel(node.type);
  const parts = entry ? ctx.text.summary(node.type, entry.params, node.params) : [];
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border bg-card px-2 py-2 shadow-xs',
        ctx.selectedId === node.id && 'border-primary ring-2 ring-primary/30',
        hasIssues(ctx.issues, node.id) && 'border-destructive/60',
      )}
    >
      <DragHandle source={{ kind: 'condition', id: node.id }} label={t('dragNode', { item: label })} disabled={ctx.readOnly} />
      <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <SelectButton id={node.id} ctx={ctx}>
        <span className="block truncate text-sm font-medium">{label}</span>
        {parts.length > 0 ? (
          <span className="block truncate text-xs text-muted-foreground">{parts.join(' · ')}</span>
        ) : (
          <span className="block text-xs text-muted-foreground">{t('notSetUp')}</span>
        )}
      </SelectButton>
      <IssueDot ctx={ctx} id={node.id} />
    </div>
  );
}

function ConditionView({ node, ctx }: { readonly node: ConditionNode; readonly ctx: NodeContext }) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  if (node.kind === 'leaf') return <LeafView node={node} ctx={ctx} />;
  if (node.kind === 'not') {
    return (
      <div
        className={cn(
          'rounded-xl border border-destructive/30 bg-destructive/5 p-2',
          ctx.selectedId === node.id && 'ring-2 ring-primary/30',
        )}
      >
        <div className="mb-1 flex items-center gap-2">
          <DragHandle source={{ kind: 'condition', id: node.id }} label={t('dragNode', { item: t('notLabel') })} disabled={ctx.readOnly} />
          <SelectButton id={node.id} ctx={ctx}>
            <span className="text-xs font-semibold tracking-wide text-destructive uppercase">{t('notLabel')}</span>
          </SelectButton>
          <IssueDot ctx={ctx} id={node.id} />
        </div>
        {node.child ? (
          <div className="pl-2">
            <ConditionView node={node.child} ctx={ctx} />
            <DropSlot zone={{ kind: 'condition', target: { kind: 'not', notId: node.id } }} label={t('dropHere')} />
          </div>
        ) : (
          <DropSlot empty zone={{ kind: 'condition', target: { kind: 'not', notId: node.id } }} label={t('dropCondition')} />
        )}
      </div>
    );
  }
  return (
    <div
      className={cn(
        'rounded-xl border bg-muted/40 p-2',
        node.kind === 'any' && 'border-info/40 bg-info/5',
        ctx.selectedId === node.id && 'ring-2 ring-primary/30',
        hasIssues(ctx.issues, node.id) && 'border-destructive/60',
      )}
    >
      <div className="mb-1 flex items-center gap-2">
        <DragHandle source={{ kind: 'condition', id: node.id }} label={t('dragNode', { item: t(`groupLabel.${node.kind}`) })} disabled={ctx.readOnly} />
        <SelectButton id={node.id} ctx={ctx}>
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t(`groupLabel.${node.kind}`)}</span>
        </SelectButton>
        <IssueDot ctx={ctx} id={node.id} />
      </div>
      {node.children.length === 0 ? (
        <DropSlot empty zone={{ kind: 'condition', target: { kind: 'group', groupId: node.id, index: 0 } }} label={t('dropCondition')} />
      ) : (
        <ol className="space-y-0 pl-2">
          <DropSlot zone={{ kind: 'condition', target: { kind: 'group', groupId: node.id, index: 0 } }} label={t('dropHere')} />
          {node.children.map((child, index) => (
            <li key={child.id}>
              <ConditionView node={child} ctx={ctx} />
              <DropSlot zone={{ kind: 'condition', target: { kind: 'group', groupId: node.id, index: index + 1 } }} label={t('dropHere')} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ActionView({ action, ctx }: { readonly action: ActionBlock; readonly ctx: NodeContext }) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  const entry = findActionEntry(ctx.catalog, action.type);
  const Icon = actionMeta(action.type).icon;
  const label = ctx.text.actionLabel(action.type);
  const parts = entry ? ctx.text.summary(action.type, entry.params, action.params) : [];
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/5 px-2 py-2',
        ctx.selectedId === action.id && 'border-primary ring-2 ring-primary/30',
        hasIssues(ctx.issues, action.id) && 'border-destructive/60',
      )}
    >
      <DragHandle source={{ kind: 'action', id: action.id }} label={t('dragNode', { item: label })} disabled={ctx.readOnly} />
      <Icon aria-hidden="true" className="size-4 shrink-0 text-accent" />
      <SelectButton id={action.id} ctx={ctx}>
        <span className="block truncate text-sm font-medium">{label}</span>
        {parts.length > 0 ? (
          <span className="block truncate text-xs text-muted-foreground">{parts.join(' · ')}</span>
        ) : (
          <span className="block text-xs text-muted-foreground">{t('notSetUp')}</span>
        )}
      </SelectButton>
      <IssueDot ctx={ctx} id={action.id} />
    </div>
  );
}

interface RuleCardProps {
  readonly rule: RuleBlock;
  readonly index: number;
  readonly count: number;
  readonly ctx: NodeContext;
  readonly onDuplicate: () => void;
  readonly onRemove: () => void;
  readonly onMove: (toIndex: number) => void;
}

function RuleCard({ rule, index, count, ctx, onDuplicate, onRemove, onMove }: RuleCardProps) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  const root = rule.when;
  return (
    <article
      aria-labelledby={`${rule.id}-title`}
      className={cn(
        'rounded-2xl border bg-card p-3 shadow-sm sm:p-4',
        ctx.selectedId === rule.id && 'border-primary ring-2 ring-primary/30',
      )}
    >
      <header className="flex items-center gap-2">
        <DragHandle source={{ kind: 'rule', id: rule.id }} label={t('dragRule', { name: rule.name })} disabled={ctx.readOnly} />
        <Badge variant="secondary" className="tabular-nums" aria-label={t('rank', { rank: index + 1 })}>
          {index + 1}
        </Badge>
        <SelectButton id={rule.id} ctx={ctx}>
          <h3 id={`${rule.id}-title`} className="truncate font-display text-base font-semibold">
            {rule.name.trim() === '' ? t('untitledRule') : rule.name}
          </h3>
        </SelectButton>
        {rule.stopProcessing ? (
          <Badge variant="outline" className="hidden gap-1 sm:inline-flex">
            <OctagonX aria-hidden="true" className="size-3" />
            {t('stops')}
          </Badge>
        ) : null}
        <IssueDot ctx={ctx} id={rule.id} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('ruleMenu', { name: rule.name })} disabled={ctx.readOnly}>
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index - 1)}>
              <ArrowUp aria-hidden="true" /> {t('moveUp')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(index + 1)}>
              <ArrowDown aria-hidden="true" /> {t('moveDown')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy aria-hidden="true" /> {t('duplicate')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove} className="text-destructive">
              <Trash aria-hidden="true" /> {t('delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="mt-3 grid gap-3">
        <section aria-label={t('when')}>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-primary uppercase">{t('when')}</h4>
          {root === null ? (
            <DropSlot empty zone={{ kind: 'condition', target: { kind: 'root', ruleBlockId: rule.id } }} label={t('dropCondition')} />
          ) : (
            <>
              <ConditionView node={root} ctx={ctx} />
              {!isGroup(root) ? (
                <DropSlot zone={{ kind: 'condition', target: { kind: 'root', ruleBlockId: rule.id } }} label={t('dropHere')} />
              ) : null}
            </>
          )}
        </section>
        <section aria-label={t('then')}>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-accent uppercase">{t('then')}</h4>
          {rule.then.length === 0 ? (
            <DropSlot empty zone={{ kind: 'actions', ruleBlockId: rule.id, index: 0 }} label={t('dropReward')} />
          ) : (
            <ol>
              <DropSlot zone={{ kind: 'actions', ruleBlockId: rule.id, index: 0 }} label={t('dropHere')} />
              {rule.then.map((action, actionIndex) => (
                <li key={action.id}>
                  <ActionView action={action} ctx={ctx} />
                  <DropSlot zone={{ kind: 'actions', ruleBlockId: rule.id, index: actionIndex + 1 }} label={t('dropHere')} />
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </article>
  );
}

/**
 * The canvas: rule cards in evaluation order, each with its condition tree (all / any / not groups,
 * nestable) and its rewards. Every block has a drag handle and is selected by clicking it; slots
 * between blocks open while a block that fits is dragged.
 */
export function Canvas({
  model,
  selectedId,
  issues,
  catalog,
  text,
  readOnly,
  onSelect,
  onAddRule,
  onDuplicateRule,
  onRemoveRule,
  onMoveRule,
}: CanvasProps) {
  const t = useTranslations('dashboard.growth.builder.canvas');
  const ctx: NodeContext = { selectedId, issues, catalog, text, readOnly, onSelect };
  return (
    <div className="space-y-1">
      {model.rules.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed p-8 text-center">
          <p className="font-display text-lg font-semibold">{t('emptyTitle')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t('emptyDescription')}</p>
        </div>
      ) : (
        <ol aria-label={t('rules')}>
          <DropSlot zone={{ kind: 'rule-slot', index: 0 }} label={t('dropRule')} />
          {model.rules.map((rule, index) => (
            <li key={rule.id}>
              <RuleCard
                rule={rule}
                index={index}
                count={model.rules.length}
                ctx={ctx}
                onDuplicate={() => onDuplicateRule(rule.id)}
                onRemove={() => onRemoveRule(rule.id)}
                onMove={(toIndex) => onMoveRule(rule.id, toIndex)}
              />
              <DropSlot zone={{ kind: 'rule-slot', index: index + 1 }} label={t('dropRule')} />
            </li>
          ))}
        </ol>
      )}
      <Button variant="outline" fullWidth leadingIcon={<Plus />} disabled={readOnly} onClick={onAddRule}>
        {t('addRule')}
      </Button>
    </div>
  );
}
