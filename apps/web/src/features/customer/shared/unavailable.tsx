import { Button } from '@pravah/ui-web/components/button';
import { PlugZap } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { type CustomerModuleKey } from './loadable';
import { accountPaths } from './paths';

/**
 * What a section shows while the module behind it is not connected to the account yet: an honest
 * "coming soon" with a way back, never an empty list that would read as "you have nothing".
 */
export async function UnavailableSection({ module }: { readonly module: CustomerModuleKey }) {
  const t = await getTranslations('customer.unavailable');
  return (
    <EmptyPageState
      icon={<PlugZap />}
      title={t('title')}
      description={t(`modules.${module}`)}
      action={
        <Button asChild variant="outline">
          <Link href={accountPaths.overview as Route}>{t('back')}</Link>
        </Button>
      }
    />
  );
}

/** The same message as a compact notice, for one part of a page that otherwise works. */
export async function UnavailableNotice({ module }: { readonly module: CustomerModuleKey }) {
  const t = await getTranslations('customer.unavailable');
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-muted/40 p-4 text-sm"
    >
      <PlugZap aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="grid gap-0.5">
        <p className="font-medium text-foreground">{t('title')}</p>
        <p className="text-muted-foreground">{t(`modules.${module}`)}</p>
      </div>
    </div>
  );
}
