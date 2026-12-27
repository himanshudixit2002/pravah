import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageShell } from '@/components/page-shell';
import { SettingsNav } from '@/features/customer/settings/components/settings-nav';
import { settingsTabFrom } from '@/features/customer/settings/model';
import { SettingsTabContent } from '@/features/customer/settings/settings-tabs';
import { SettingsSkeleton } from '@/features/customer/shared/skeletons';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('customer.settings');
  return { title: t('title') };
}

/** Profile, security, linked businesses and privacy; one section per `?tab=`. */
export default async function AccountSettingsPage({ searchParams }: PageProps<'/account/settings'>) {
  const [query, t] = await Promise.all([searchParams, getTranslations('customer.settings')]);
  const tab = settingsTabFrom(query.tab);
  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      toolbar={<SettingsNav active={tab} />}
    >
      <Suspense key={tab} fallback={<SettingsSkeleton />}>
        <SettingsTabContent tab={tab} />
      </Suspense>
    </PageShell>
  );
}
