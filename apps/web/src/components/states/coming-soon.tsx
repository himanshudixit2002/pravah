import { Badge } from '@pravah/ui-web/components/badge';
import { Hammer } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from './empty-page-state';

/**
 * What a navigation destination shows until its surface is built in this release (the shell ships
 * navigation first; the web surface items replace these routes with the real pages).
 */
export async function ComingSoon({ page }: { readonly page: string }) {
  const t = await getTranslations('common.comingSoon');
  return (
    <EmptyPageState
      icon={<Hammer />}
      title={
        <span className="inline-flex flex-wrap items-center justify-center gap-2">
          {page}
          <Badge variant="secondary">{t('badge')}</Badge>
        </span>
      }
      description={t('description', { page })}
    />
  );
}
