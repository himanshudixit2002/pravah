import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { adminQuery } from '@/features/admin/server/scope';
import { SettingsForm } from '@/features/admin/settings/settings-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('settings') };
}

/** `/admin/settings`: the platform's global settings, validated by their own schemas. */
export default async function AdminSettingsPage() {
  const [settings, t, tNav] = await Promise.all([
    adminQuery(({ platformAdmin, ctx }) => platformAdmin.queries.getGlobalSettings.execute({}, ctx)),
    getTranslations('admin.settings'),
    getTranslations('nav.admin.items'),
  ]);
  return (
    <PageShell title={tNav('settings')} description={t('description')}>
      <SettingsForm
        key={settings.meta.map((meta) => `${meta.field}:${meta.version}`).join(',')}
        settings={settings}
      />
    </PageShell>
  );
}
