import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { SettingsView } from '@/features/settings/components/settings-view';
import { loadSettingsPage } from '@/features/settings/server/load-settings-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.settings');
  return { title: t('title') };
}

/** `/app/[orgSlug]/settings`: every settings section in tabs (`organization.manage`). */
export default async function SettingsPage({ params }: PageProps<'/app/[orgSlug]/settings'>) {
  const { orgSlug } = await params;
  const [data, t] = await Promise.all([
    loadSettingsPage(orgSlug),
    getTranslations('dashboard.company.settings'),
  ]);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <SettingsView {...data} />
    </PageShell>
  );
}
