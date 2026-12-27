'use client';

import { Button } from '@pravah/ui-web/components/button';
import { FileJson } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { downloadText } from '@/features/accounting/shared/download';
import { useActionRunner } from '@/features/accounting/shared/use-action';
import { gstr1FileName } from '../model/gst-views';
import { exportGstr1Json } from '../server/actions';

/** Downloads the month's GSTR-1 as JSON for upload in the GSTN offline tool. */
export function Gstr1ExportButton({
  orgSlug,
  period,
  gstin,
}: {
  readonly orgSlug: string;
  readonly period: string;
  readonly gstin: string;
}) {
  const t = useTranslations('dashboard.gst');
  const { pending, run } = useActionRunner();
  return (
    <Button
      leadingIcon={<FileJson />}
      loading={pending}
      onClick={() =>
        run(() => exportGstr1Json({ orgSlug, input: { period, gstin } }), {
          success: t('exported'),
          onSuccess: (json) =>
            downloadText(
              JSON.stringify(json, null, 2),
              gstr1FileName(gstin, period),
              'application/json',
            ),
        })
      }
    >
      {t('exportJson')}
    </Button>
  );
}
