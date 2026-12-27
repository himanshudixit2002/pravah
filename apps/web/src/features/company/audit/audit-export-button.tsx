'use client';

import type { ExportAuditCsvInput } from '@pravah/audit';
import { Button, type ButtonProps } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionRunner } from '../shared/use-action-runner';
import { exportAuditCsv } from './actions';

/** Saves text as a file through a temporary object URL (no server round trip for the bytes). */
export function saveTextFile(contents: string, fileName: string, type = 'text/csv'): void {
  const url = URL.createObjectURL(new Blob([contents], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** Downloads the audit log (for the given filters) as CSV; warns when the export was capped. */
export function AuditExportButton({
  orgSlug,
  filter = {},
  variant = 'outline',
}: {
  readonly orgSlug: string;
  readonly filter?: ExportAuditCsvInput;
  readonly variant?: ButtonProps['variant'];
}) {
  const t = useTranslations('dashboard.company.audit.export');
  const { pending, run } = useActionRunner();
  const download = () =>
    run(() => exportAuditCsv({ orgSlug, filter }), {
      onSuccess: (output) => {
        saveTextFile(output.csv, output.fileName);
        if (output.truncated) toast.warning(t('truncated', { count: output.rowCount }));
        else toast.success(t('done', { count: output.rowCount }));
      },
    });
  return (
    <Button
      type="button"
      variant={variant}
      leadingIcon={<Download />}
      loading={pending}
      onClick={download}
    >
      {t('button')}
    </Button>
  );
}
