'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Download, FileArchive, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { settleAction, useServerAction } from '../../shared/use-server-action';
import { canRequestDataExport, type DataExportView, type DeletionView } from '../model';
import {
  cancelAccountDeletion,
  requestAccountDataExport,
  scheduleAccountDeletion,
} from '../server/actions';

export interface DataExportCardProps {
  readonly view: DataExportView;
  /** When the newest request was made / finished, formatted in the customer's zone. */
  readonly requestedOn: string | null;
  readonly completedOn: string | null;
  readonly downloadUrl: string | null;
}

/** "Export my data": one archive of everything the account holds, prepared in the background. */
export function DataExportCard({
  view,
  requestedOn,
  completedOn,
  downloadUrl,
}: DataExportCardProps) {
  const t = useTranslations('customer.settings.export');
  const { pending, run } = useServerAction();
  const status = (() => {
    switch (view.kind) {
      case 'none':
        return null;
      case 'pending':
        return (
          <Badge variant="info" dot>
            {t('preparing', { date: requestedOn ?? '' })}
          </Badge>
        );
      case 'ready':
        return (
          <Badge variant="success" dot>
            {t('ready', { date: completedOn ?? '' })}
          </Badge>
        );
      case 'failed':
        return (
          <Badge variant="destructive" dot>
            {t('failed')}
          </Badge>
        );
    }
  })();

  return (
    <div className="grid gap-3" aria-live="polite">
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      {status ? <div>{status}</div> : null}
      <div className="flex flex-wrap gap-2">
        {view.kind === 'ready' && downloadUrl ? (
          <Button asChild>
            <a href={downloadUrl} download rel="noopener">
              <Download aria-hidden="true" />
              {t('download')}
            </a>
          </Button>
        ) : null}
        {canRequestDataExport(view) ? (
          <Button
            type="button"
            variant={view.kind === 'ready' ? 'outline' : 'default'}
            loading={pending}
            leadingIcon={view.kind === 'none' ? <FileArchive /> : <RotateCcw />}
            onClick={() => run(() => requestAccountDataExport({}))}
          >
            {view.kind === 'none' ? t('request') : t('requestAgain')}
          </Button>
        ) : null}
      </div>
      {view.kind === 'ready' && !downloadUrl ? (
        <p className="text-sm text-muted-foreground">{t('linkUnavailable')}</p>
      ) : null}
    </div>
  );
}

export interface DeleteAccountCardProps {
  readonly deletion: DeletionView;
  /** The deletion date, formatted in the customer's zone. */
  readonly scheduledOn: string | null;
  readonly graceDays: number;
}

/**
 * "Delete my account": scheduled after a grace period during which everything keeps working and
 * the customer can change their mind; then the profile is anonymised for good.
 */
export function DeleteAccountCard({ deletion, scheduledOn, graceDays }: DeleteAccountCardProps) {
  const t = useTranslations('customer.settings.deletion');
  const { pending, run } = useServerAction();
  const [confirming, setConfirming] = useState(false);

  if (deletion.scheduled) {
    return (
      <div className="grid gap-3">
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {t('scheduled', { date: scheduledOn ?? '', days: deletion.daysLeft ?? 0 })}
        </div>
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          loading={pending}
          leadingIcon={<Undo2 />}
          onClick={() => run(() => cancelAccountDeletion({}))}
        >
          {t('cancel')}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">{t('description', { days: graceDays })}</p>
      <Button
        type="button"
        variant="destructive"
        className="justify-self-start"
        leadingIcon={<Trash2 />}
        onClick={() => setConfirming(true)}
      >
        {t('request')}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('confirmTitle')}
        description={t('confirmDescription', { days: graceDays })}
        confirmLabel={t('confirm')}
        destructive
        onConfirm={async () => {
          await settleAction(
            () => scheduleAccountDeletion({}),
            () => setConfirming(false),
          );
        }}
      />
    </div>
  );
}
