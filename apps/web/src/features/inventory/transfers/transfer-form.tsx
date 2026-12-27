'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useDebouncedValue } from '@/features/catalog/shared/use-debounced-value';
import { createTransferAction, searchVariantsAction, type VariantOption } from '../server/actions';
import type { Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';

const QUANTITY = /^\d+(?:\.\d{1,3})?$/;

interface Line {
  readonly item: VariantOption;
  readonly quantity: string;
}

export type TransferDraftProblem = 'SAME_LOCATION' | 'NO_LINES' | 'INVALID_QUANTITY' | null;

/** What stops a transfer draft from being created (checked again by the server). */
export function draftProblem(from: string, to: string, lines: readonly Line[]): TransferDraftProblem {
  if (from === to) return 'SAME_LOCATION';
  if (lines.length === 0) return 'NO_LINES';
  return lines.some((line) => !QUANTITY.test(line.quantity.trim()) || Number(line.quantity) <= 0)
    ? 'INVALID_QUANTITY'
    : null;
}

/** A new transfer: from and to, items with quantities, notes. Created as a draft to dispatch. */
export function TransferForm({
  orgSlug,
  locations,
  open,
  onOpenChange,
}: {
  readonly orgSlug: string;
  readonly locations: readonly Location[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('dashboard.inventory.transfers.form');
  const errors = useInventoryErrors();
  const [from, setFrom] = useState(locations[0]?.id ?? '');
  const [to, setTo] = useState(locations[1]?.id ?? locations[0]?.id ?? '');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<TransferDraftProblem | 'SERVER'>(null);
  const [serverMessage, setServerMessage] = useState('');
  const [pending, startTransition] = useTransition();
  const search = useDebouncedValue(query.trim(), 300);
  const results = useQuery({
    queryKey: ['inventory', 'variant-search', orgSlug, search],
    enabled: open && search.length >= 2,
    queryFn: async () => {
      const result = await searchVariantsAction({ orgSlug, query: search });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  });
  const options = locations.map((location) => ({ value: location.id, label: location.name }));

  const reset = () => {
    setLines([]);
    setNotes('');
    setQuery('');
    setProblem(null);
  };

  const submit = () => {
    const found = draftProblem(from, to, lines);
    setProblem(found);
    if (found !== null) return;
    startTransition(async () => {
      const result = await createTransferAction({
        orgSlug,
        fromLocationId: from,
        toLocationId: to,
        lines: lines.map((line) => ({ variantId: line.item.variantId, quantity: line.quantity.trim() })),
        ...(notes.trim() === '' ? {} : { notes: notes.trim() }),
      });
      if (!result.ok) {
        setProblem('SERVER');
        setServerMessage(errors.message(result.error));
        return;
      }
      toast.success(t('created', { number: result.data.number }));
      reset();
      onOpenChange(false);
    });
  };

  const problemText =
    problem === 'SAME_LOCATION'
      ? t('sameLocation')
      : problem === 'NO_LINES'
        ? t('noLines')
        : problem === 'INVALID_QUANTITY'
          ? t('invalidQuantity')
          : problem === 'SERVER'
            ? serverMessage
            : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="transfer-from">{t('from')}</Label>
              <SimpleSelect id="transfer-from" value={from} onValueChange={setFrom} options={options} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="transfer-to">{t('to')}</Label>
              <SimpleSelect id="transfer-to" value={to} onValueChange={setTo} options={options} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="transfer-search">{t('addItems')}</Label>
            <Input
              id="transfer-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('searchPlaceholder')}
              prefix={<Search />}
              maxLength={200}
            />
            {search.length >= 2 ? (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border" aria-live="polite">
                {results.isFetching ? (
                  <div className="flex justify-center p-3">
                    <Spinner label={t('searching')} />
                  </div>
                ) : (results.data?.length ?? 0) === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">{t('noResults')}</p>
                ) : (
                  <ul>
                    {results.data?.map((item) => {
                      const added = lines.some((line) => line.item.variantId === item.variantId);
                      return (
                        <li key={item.variantId} className="flex items-center gap-2 border-b border-border px-3 py-2 last:border-b-0">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{item.label}</span>
                            {item.sku ? <span className="text-xs text-muted-foreground">{item.sku}</span> : null}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            leadingIcon={<Plus />}
                            disabled={added}
                            onClick={() => setLines((current) => [...current, { item, quantity: '1' }])}
                          >
                            {added ? t('added') : t('add')}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
          {lines.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {lines.map((line, index) => (
                <li key={line.item.variantId} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{line.item.label}</span>
                  <Input
                    size="sm"
                    inputMode="decimal"
                    className="w-24 text-right"
                    value={line.quantity}
                    suffix={line.item.unit}
                    aria-label={t('quantityFor', { name: line.item.label })}
                    onChange={(event) =>
                      setLines((current) =>
                        current.map((candidate, i) => (i === index ? { ...candidate, quantity: event.target.value } : candidate)),
                      )
                    }
                  />
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    label={t('remove', { name: line.item.label })}
                    onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
                  >
                    <Trash2 />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="transfer-notes">{t('notes')}</Label>
            <Textarea id="transfer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={1000} />
          </div>
          {problemText ? (
            <p role="alert" className="text-sm text-destructive">
              {problemText}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button type="button" loading={pending} onClick={submit}>
            {t('create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
