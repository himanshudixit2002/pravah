'use client';

import { Button } from '@pravah/ui-web/components/button';
import { FileDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { exportToTally } from '../server/actions/journals';
import { downloadText } from '../shared/download';
import { useActionRunner } from '../shared/use-action';

/** Downloads the posted journals of a range as Tally XML (vouchers ready for Tally's import). */
export function TallyExportButton({
  orgSlug,
  range,
}: {
  readonly orgSlug: string;
  readonly range: { readonly from: string; readonly to: string };
}) {
  const t = useTranslations('dashboard.accounting.journals');
  const { pending, run } = useActionRunner();
  return (
    <Button
      variant="outline"
      leadingIcon={<FileDown />}
      loading={pending}
      onClick={() =>
        run(() => exportToTally({ orgSlug, input: { from: range.from, to: range.to } }), {
          onSuccess: (file) => downloadText(file.content, file.fileName, file.mediaType),
          success: t('tallyDone'),
        })
      }
    >
      {t('tallyExport')}
    </Button>
  );
}
