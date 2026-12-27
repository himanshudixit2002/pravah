'use client';

import type { TransferDto, TransferStatus } from '@pravah/inventory';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@pravah/ui-web/components/sheet';
import { ArrowLeftRight, ArrowRight, Plus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import type { ItemName, Location } from '../server/load';
import { TransferForm } from './transfer-form';
import { TransferPanel } from './transfer-panel';

const ANY = 'any';
const STATUS_BADGE = { draft: 'secondary', dispatched: 'info', received: 'success', cancelled: 'outline' } as const;

export interface TransfersViewProps {
  readonly orgSlug: string;
  readonly transfers: readonly TransferDto[];
  readonly names: Readonly<Record<string, ItemName>>;
  readonly locations: readonly Location[];
  readonly statuses: readonly TransferStatus[];
  readonly status: TransferStatus | null;
  readonly canTransfer: boolean;
  readonly timeZone: string;
}

/** Transfers between locations: create, then dispatch and receive (in parts if needed). */
export function TransfersView({
  orgSlug,
  transfers,
  names,
  locations,
  statuses,
  status,
  canTransfer,
  timeZone,
}: TransfersViewProps) {
  const t = useTranslations('dashboard.inventory.transfers');
  const format = useFormatter();
  const { update, pending } = useTableUrl();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = transfers.find((transfer) => transfer.id === openId) ?? null;
  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center" aria-busy={pending}>
        <SimpleSelect
          aria-label={t('statusFilter')}
          className="sm:w-48"
          value={status ?? ANY}
          onValueChange={(value) => update({ filters: { status: value === ANY ? null : value } })}
          options={[{ value: ANY, label: t('allStatuses') }, ...statuses.map((value) => ({ value, label: t(`status.${value}`) }))]}
        />
        {canTransfer ? (
          <Button
            type="button"
            leadingIcon={<Plus />}
            className="sm:ml-auto"
            disabled={locations.length < 2}
            onClick={() => setCreating(true)}
          >
            {t('new')}
          </Button>
        ) : null}
      </div>
      {locations.length < 2 ? <p className="text-sm text-muted-foreground">{t('needTwoLocations')}</p> : null}
      {transfers.length === 0 ? (
        <EmptyState icon={<ArrowLeftRight />} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {transfers.map((transfer) => (
            <li key={transfer.id}>
              <button
                type="button"
                onClick={() => setOpenId(transfer.id)}
                className="flex w-full flex-col gap-2 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:gap-4"
              >
                <span className="font-mono text-sm font-semibold">{transfer.number}</span>
                <span className="flex items-center gap-2 text-sm">
                  {locationName(transfer.fromLocationId)}
                  <ArrowRight aria-label={t('to')} className="size-4 text-muted-foreground" />
                  {locationName(transfer.toLocationId)}
                </span>
                <span className="text-sm text-muted-foreground">{t('lineCount', { count: transfer.lines.length })}</span>
                <span className="flex items-center gap-2 sm:ml-auto">
                  {transfer.isPartiallyReceived && transfer.status === 'dispatched' ? (
                    <Badge variant="warning" size="sm">
                      {t('partlyReceived')}
                    </Badge>
                  ) : null}
                  <Badge variant={STATUS_BADGE[transfer.status]} size="sm">
                    {t(`status.${transfer.status}`)}
                  </Badge>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">
                    {format.dateTime(new Date(transfer.createdAt), { dateStyle: 'medium', timeZone })}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open !== null} onOpenChange={(next) => (next ? undefined : setOpenId(null))}>
        <SheetContent side="right" className="w-full sm:max-w-xl">
          {open ? (
            <>
              <SheetHeader>
                <SheetTitle>{t('panelTitle', { number: open.number })}</SheetTitle>
                <SheetDescription>{t('panelDescription')}</SheetDescription>
              </SheetHeader>
              <div className="px-1 py-4">
                <TransferPanel
                  key={`${open.id}:${open.version}`}
                  orgSlug={orgSlug}
                  transfer={open}
                  locations={locations}
                  names={names}
                  canTransfer={canTransfer}
                  timeZone={timeZone}
                />
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
      {canTransfer ? (
        <TransferForm orgSlug={orgSlug} locations={locations} open={creating} onOpenChange={setCreating} />
      ) : null}
    </div>
  );
}
