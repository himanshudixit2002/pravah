'use client';

import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Download } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { exportProductsAction } from '../server/import-actions';

/** Saves text as a file through a temporary object URL (no new tab, no server round trip). */
export function downloadText(content: string, filename: string, contentType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${contentType};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Exports the list with its current filters, in the same columns the import reads. */
export function ExportButton({ orgSlug }: { readonly orgSlug: string }) {
  const t = useTranslations('dashboard.catalog.products');
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      const result = await exportProductsAction({ orgSlug, query: searchParams.toString() });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      downloadText(result.data.content, result.data.filename, result.data.contentType);
      toast.success(t('exported', { count: result.data.rowCount }));
    });
  return (
    <Button type="button" variant="outline" leadingIcon={<Download />} loading={pending} onClick={run}>
      {t('export')}
    </Button>
  );
}
