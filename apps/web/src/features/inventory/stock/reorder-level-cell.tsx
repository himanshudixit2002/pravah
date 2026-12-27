'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { formatQuantity } from '@/features/catalog/shared/quantity';
import { setReorderLevelAction } from '../server/actions';
import { useInventoryErrors } from '../shared/use-inventory-errors';

const QUANTITY = /^\d+(?:\.\d{1,3})?$/;

export interface ReorderLevelCellProps {
  readonly orgSlug: string;
  readonly variantId: string;
  readonly locationId: string;
  readonly itemName: string;
  /** The level in effect (the location's own, else the catalog default). */
  readonly level: string | null;
  /** True when this location has its own level (it can be cleared back to the default). */
  readonly overridden: boolean;
  readonly editable: boolean;
}

/**
 * The low-stock level, edited in place: Enter saves, Escape cancels, an empty value returns to the
 * catalog default. The new value shows at once and rolls back if the server refuses it.
 */
export function ReorderLevelCell({
  orgSlug,
  variantId,
  locationId,
  itemName,
  level,
  overridden,
  editable,
}: ReorderLevelCellProps) {
  const t = useTranslations('dashboard.inventory.stock');
  const locale = useLocale();
  const errors = useInventoryErrors();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(level ?? '');
  const [shown, showLevel] = useOptimistic(level);
  const [pending, startTransition] = useTransition();
  const invalid = draft.trim() !== '' && !QUANTITY.test(draft.trim());

  const save = () => {
    if (invalid) return;
    const next = draft.trim() === '' ? null : draft.trim();
    setEditing(false);
    if (next === level) return;
    startTransition(async () => {
      showLevel(next);
      const result = await setReorderLevelAction({ orgSlug, variantId, locationId, reorderLevel: next });
      if (!result.ok) toast.error(errors.message(result.error));
    });
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
        <Input
          size="sm"
          value={draft}
          autoFocus
          inputMode="decimal"
          invalid={invalid}
          aria-label={t('reorderFor', { name: itemName })}
          className="w-24"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            } else if (event.key === 'Escape') {
              setDraft(level ?? '');
              setEditing(false);
            }
          }}
          onBlur={save}
        />
      </div>
    );
  }
  const text = shown === null ? t('noLevel') : formatQuantity(shown, locale);
  if (!editable) return <span className="tabular-nums text-muted-foreground">{text}</span>;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="tabular-nums"
      aria-label={t('editReorder', { name: itemName, level: text })}
      title={overridden ? t('overridden') : t('catalogDefault')}
      loading={pending}
      onClick={(event) => {
        event.stopPropagation();
        setDraft(shown ?? '');
        setEditing(true);
      }}
    >
      {text}
      {overridden ? <span aria-hidden="true">*</span> : null}
    </Button>
  );
}
