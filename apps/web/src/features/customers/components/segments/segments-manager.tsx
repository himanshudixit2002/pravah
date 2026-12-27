'use client';

import { type SegmentDto } from '@pravah/customers';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Filter, Plus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { customerRoutes } from '@/features/sales/common/routes';
import { SegmentEditor } from './segment-editor';

type Selection = { readonly kind: 'new' } | { readonly kind: 'segment'; readonly id: string };

/** Saved segments on one side, the builder for the chosen (or a new) segment on the other. */
export function SegmentsManager({
  orgSlug,
  segments,
  canManage,
}: {
  readonly orgSlug: string;
  readonly segments: readonly SegmentDto[];
  readonly canManage: boolean;
}) {
  const t = useTranslations('dashboard.customers.segments');
  const first = segments[0];
  const [selection, setSelection] = useState<Selection>(
    first ? { kind: 'segment', id: first.id } : { kind: 'new' },
  );
  const selected =
    selection.kind === 'segment'
      ? (segments.find((segment) => segment.id === selection.id) ?? null)
      : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <nav aria-label={t('listLabel')} className="grid content-start gap-2">
        {canManage ? (
          <Button
            variant={selection.kind === 'new' ? 'default' : 'outline'}
            leadingIcon={<Plus />}
            onClick={() => setSelection({ kind: 'new' })}
          >
            {t('new')}
          </Button>
        ) : null}
        {segments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="grid gap-1">
            {segments.map((segment) => {
              const active = selection.kind === 'segment' && selection.id === segment.id;
              return (
                <li key={segment.id}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => setSelection({ kind: 'segment', id: segment.id })}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                      'hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      active && 'bg-muted font-medium',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Filter aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{segment.name}</span>
                    </span>
                    {segment.isSystem ? (
                      <Badge variant="outline" size="sm">
                        {t('system')}
                      </Badge>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
      <div className="grid gap-3">
        {selected ? (
          <div className="flex justify-end">
            <Button asChild variant="ghost" size="sm">
              <Link href={customerRoutes.customersInSegment(orgSlug, selected.id)}>
                {t('viewCustomers')}
              </Link>
            </Button>
          </div>
        ) : null}
        <SegmentEditor
          key={selected ? `${selected.id}:${selected.version}` : 'new'}
          orgSlug={orgSlug}
          segment={selected}
          canManage={canManage}
          onSaved={(segment) => setSelection({ kind: 'segment', id: segment.id })}
        />
      </div>
    </div>
  );
}
