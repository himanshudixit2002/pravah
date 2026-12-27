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
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Bookmark, BookmarkPlus, Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useOptimistic, useState, useTransition } from 'react';
import { toast } from '@pravah/ui-web/components/toaster';
import { useActionRunner } from '@/features/accounting/shared/use-action';
import { deleteReportFilter, saveReportFilter } from '../server/actions';

export interface SavedFilterItem {
  readonly id: string;
  readonly name: string;
  readonly reportTitle: string;
  readonly href: Route;
}

/** The member's saved filters: open one to rerun its report, or delete it (optimistically). */
export function SavedFiltersPanel({
  orgSlug,
  filters,
}: {
  readonly orgSlug: string;
  readonly filters: readonly SavedFilterItem[];
}) {
  const t = useTranslations('dashboard.reports.savedFilters');
  const [visible, removeLocally] = useOptimistic(filters, (current, id: string) =>
    current.filter((filter) => filter.id !== id),
  );
  const [, startTransition] = useTransition();
  if (visible.length === 0) return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  return (
    <ul className="divide-y divide-border">
      {visible.map((filter) => (
        <li key={filter.id} className="flex items-center justify-between gap-3 py-2">
          <Link
            href={filter.href}
            className="flex min-w-0 items-center gap-2 text-sm hover:underline"
          >
            <Bookmark aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 truncate">
              <span className="font-medium">{filter.name}</span>
              <span className="text-muted-foreground"> · {filter.reportTitle}</span>
            </span>
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('delete', { name: filter.name })}
            onClick={() =>
              startTransition(async () => {
                removeLocally(filter.id);
                const result = await deleteReportFilter({
                  orgSlug,
                  input: { filterId: filter.id },
                });
                if (result.ok) toast.success(t('deleted'));
                else toast.error(result.error.message);
              })
            }
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Saves the report's current parameters under a name. */
export function SaveFilterButton({
  orgSlug,
  reportId,
  params,
}: {
  readonly orgSlug: string;
  readonly reportId: string;
  readonly params: Readonly<Record<string, string | number | boolean>>;
}) {
  const t = useTranslations('dashboard.reports.savedFilters');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const { pending, run } = useActionRunner();
  return (
    <>
      <Button variant="outline" leadingIcon={<BookmarkPlus />} onClick={() => setOpen(true)}>
        {t('save')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('saveTitle')}</DialogTitle>
            <DialogDescription>{t('saveDescription')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () => saveReportFilter({ orgSlug, input: { reportId, name: name.trim(), params } }),
                {
                  success: t('saved'),
                  onSuccess: () => {
                    setOpen(false);
                    setName('');
                  },
                },
              );
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-name`}>{t('name')}</Label>
              <Input
                id={`${id}-name`}
                value={name}
                maxLength={80}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" disabled={name.trim() === ''} loading={pending}>
                {t('confirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
