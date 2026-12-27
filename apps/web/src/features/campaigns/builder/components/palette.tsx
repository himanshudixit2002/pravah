'use client';

import { useDraggable } from '@dnd-kit/core';
import { type FeatureKey } from '@pravah/kernel';
import { Input } from '@pravah/ui-web/components/input';
import { Ban, GripVertical, Layers, ListTree, Lock, Plus, Search, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { type BuilderCatalog } from '../model/catalog';
import { encodeSource, type DragSource } from '../model/drop';
import { type BuilderText } from './use-builder-text';
import { ACTION_GROUPS, CONDITION_GROUPS, actionMeta, conditionMeta } from './vocabulary';

export interface PaletteProps {
  readonly catalog: BuilderCatalog;
  readonly text: BuilderText;
  /** Plan features the organization has (locked actions show the upgrade prompt instead). */
  readonly features: Readonly<Partial<Record<FeatureKey, boolean>>>;
  readonly disabled: boolean;
  /** Click (or Enter) on an item: add it where the selection is. */
  readonly onAdd: (source: DragSource) => void;
  /** A locked item was used: offer the plan that unlocks `feature`. */
  readonly onLocked: (feature: FeatureKey) => void;
}

interface ItemProps {
  readonly source: DragSource;
  readonly icon: LucideIcon;
  readonly label: string;
  readonly description: string;
  readonly lockedBy: FeatureKey | null;
  readonly disabled: boolean;
  readonly onAdd: (source: DragSource) => void;
  readonly onLocked: (feature: FeatureKey) => void;
}

function PaletteItem({ source, icon: Icon, label, description, lockedBy, disabled, onAdd, onLocked }: ItemProps) {
  const t = useTranslations('dashboard.growth.builder.palette');
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: encodeSource(source),
    disabled: disabled || lockedBy !== null,
  });
  return (
    <li
      ref={setNodeRef}
      className={cn(
        'group flex items-center gap-2 rounded-lg border bg-card px-2 py-1.5 text-sm shadow-xs transition-shadow',
        isDragging && 'opacity-40',
        lockedBy === null && !disabled && 'hover:shadow-sm',
      )}
    >
      <span
        {...listeners}
        {...attributes}
        aria-label={t('drag', { item: label })}
        className={cn(
          'flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          (disabled || lockedBy !== null) && 'cursor-not-allowed opacity-50',
        )}
      >
        <GripVertical aria-hidden="true" className="size-4" />
      </span>
      <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <button
        type="button"
        disabled={disabled}
        title={description}
        onClick={() => (lockedBy !== null ? onLocked(lockedBy) : onAdd(source))}
        className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
      >
        <span className="truncate">{label}</span>
        {lockedBy !== null ? (
          <Lock aria-label={t('locked')} className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <Plus aria-label={t('add', { item: label })} className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
        )}
      </button>
    </li>
  );
}

/**
 * The left palette: conditions, rewards and logic blocks to drag onto the canvas (or click to add
 * where the selection is). Rewards the plan does not include are shown locked; using one opens
 * the upgrade prompt for the feature it needs.
 */
export function Palette({ catalog, text, features, disabled, onAdd, onLocked }: PaletteProps) {
  const t = useTranslations('dashboard.growth.builder.palette');
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const matches = (label: string, description: string) =>
    needle === '' || `${label} ${description}`.toLocaleLowerCase().includes(needle);

  const logic: readonly { source: DragSource; icon: LucideIcon; key: 'all' | 'any' | 'not' }[] = [
    { source: { kind: 'palette-group', group: 'all' }, icon: Layers, key: 'all' },
    { source: { kind: 'palette-group', group: 'any' }, icon: ListTree, key: 'any' },
    { source: { kind: 'palette-group', group: 'not' }, icon: Ban, key: 'not' },
  ];

  return (
    <nav aria-label={t('title')} className="flex h-full flex-col gap-4">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('search')}
          aria-label={t('search')}
          className="pl-9"
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('hint')}</p>
      {CONDITION_GROUPS.map((group) => {
        const items = catalog.conditions.filter(
          (entry) =>
            conditionMeta(entry.type).group === group &&
            matches(text.conditionLabel(entry.type), text.conditionDescription(entry.type)),
        );
        if (items.length === 0) return null;
        return (
          <section key={`c-${group}`} aria-labelledby={`palette-c-${group}`}>
            <h3 id={`palette-c-${group}`} className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {t(`conditionGroups.${group}`)}
            </h3>
            <ul className="space-y-1.5">
              {items.map((entry) => (
                <PaletteItem
                  key={entry.type}
                  source={{ kind: 'palette-condition', type: entry.type }}
                  icon={conditionMeta(entry.type).icon}
                  label={text.conditionLabel(entry.type)}
                  description={text.conditionDescription(entry.type)}
                  lockedBy={null}
                  disabled={disabled}
                  onAdd={onAdd}
                  onLocked={onLocked}
                />
              ))}
            </ul>
          </section>
        );
      })}
      <section aria-labelledby="palette-logic">
        <h3 id="palette-logic" className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('logic')}
        </h3>
        <ul className="space-y-1.5">
          {logic
            .filter((item) => matches(t(`groups.${item.key}.label`), t(`groups.${item.key}.description`)))
            .map((item) => (
              <PaletteItem
                key={item.key}
                source={item.source}
                icon={item.icon}
                label={t(`groups.${item.key}.label`)}
                description={t(`groups.${item.key}.description`)}
                lockedBy={null}
                disabled={disabled}
                onAdd={onAdd}
                onLocked={onLocked}
              />
            ))}
        </ul>
      </section>
      {ACTION_GROUPS.map((group) => {
        const items = catalog.actions.filter(
          (entry) =>
            actionMeta(entry.type).group === group &&
            matches(text.actionLabel(entry.type), text.actionDescription(entry.type)),
        );
        if (items.length === 0) return null;
        return (
          <section key={`a-${group}`} aria-labelledby={`palette-a-${group}`}>
            <h3 id={`palette-a-${group}`} className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {t(`actionGroups.${group}`)}
            </h3>
            <ul className="space-y-1.5">
              {items.map((entry) => (
                <PaletteItem
                  key={entry.type}
                  source={{ kind: 'palette-action', type: entry.type }}
                  icon={actionMeta(entry.type).icon}
                  label={text.actionLabel(entry.type)}
                  description={text.actionDescription(entry.type)}
                  lockedBy={entry.features.find((feature) => features[feature] !== true) ?? null}
                  disabled={disabled}
                  onAdd={onAdd}
                  onLocked={onLocked}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
