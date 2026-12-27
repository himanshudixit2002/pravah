'use client';

import type { AuditEntryDto } from '@pravah/audit';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { ChevronDown } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { formatDateTime } from '@/i18n/format';
import { cn } from '@/lib/cn';
import { DiffViewer } from './diff-viewer';

export interface AuditLogProps {
  readonly entries: readonly AuditEntryDto[];
  readonly currentUserId: string | null;
  readonly timeZone: string;
}

/** Newest first; each entry opens to its before/after diff, IP, device and request id. */
export function AuditLog({ entries, currentUserId, timeZone }: AuditLogProps) {
  const t = useTranslations('dashboard.company.audit');
  const locale = useLocale();
  const [open, setOpen] = useState<string | null>(null);

  const actorOf = (entry: AuditEntryDto) => {
    if (entry.actorType !== 'user') return t(`filters.actors.${entry.actorType}`);
    if (entry.actorId === currentUserId) return t('you');
    return entry.actorId ? t('userReference', { reference: entry.actorId.slice(0, 8) }) : t('unknown');
  };

  return (
    <ol className="divide-y divide-border rounded-xl border border-border">
      {entries.map((entry) => {
        const expanded = open === entry.id;
        const panelId = `audit-${entry.id}`;
        return (
          <li key={entry.id}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setOpen(expanded ? null : entry.id)}
              className="flex w-full flex-col gap-2 p-4 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="w-40 shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatDateTime(entry.occurredAt, { locale, timeZone })}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-sm">{entry.action}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {entry.subjectType} · {entry.subjectId}
                </span>
              </span>
              <Badge variant={entry.actorType === 'user' ? 'secondary' : 'outline'}>{actorOf(entry)}</Badge>
              <ChevronDown
                aria-hidden="true"
                className={cn('hidden size-4 shrink-0 text-muted-foreground transition-transform sm:block', expanded && 'rotate-180')}
              />
            </button>
            {expanded ? (
              <div id={panelId} className="grid gap-3 px-4 pb-4">
                <DiffViewer entry={entry} />
                <dl className="grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3">
                  <div>
                    <dt className="inline">{t('ip')}: </dt>
                    <dd className="inline font-mono">{entry.ip ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="inline">{t('device')}: </dt>
                    <dd className="inline">{entry.device ?? '—'}</dd>
                  </div>
                  <div className="truncate">
                    <dt className="inline">{t('request')}: </dt>
                    <dd className="inline font-mono">{entry.correlationId}</dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Older entries come from the keyset cursor; "newest" drops it. */
export function AuditPager({
  newerHref,
  olderHref,
}: {
  readonly newerHref: string | null;
  readonly olderHref: string | null;
}) {
  const t = useTranslations('dashboard.company.audit');
  if (!newerHref && !olderHref) return null;
  return (
    <nav aria-label={t('pager')} className="flex justify-between gap-2">
      {newerHref ? (
        <Button asChild variant="outline">
          <Link href={newerHref as Route}>{t('newest')}</Link>
        </Button>
      ) : (
        <span />
      )}
      {olderHref ? (
        <Button asChild variant="outline">
          <Link href={olderHref as Route}>{t('older')}</Link>
        </Button>
      ) : null}
    </nav>
  );
}
