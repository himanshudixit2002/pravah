import { Card, CardContent } from '@pravah/ui-web/components/card';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { NewCustomerForm } from '@/features/customers/components/new-customer-form';
import { loadCustomerPermissions } from '@/features/customers/server/load';
import { customerRoutes } from '@/features/sales/common/routes';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.customers.form');
  return { title: t('createTitle') };
}

export default async function NewCustomerPage({ params }: PageProps<'/app/[orgSlug]/customers/new'>) {
  const { orgSlug } = await params;
  const [permissions, t, tList] = await Promise.all([
    loadCustomerPermissions(orgSlug),
    getTranslations('dashboard.customers.form'),
    getTranslations('dashboard.customers.list'),
  ]);
  if (!permissions.manage) notFound();
  return (
    <PageShell
      title={t('createTitle')}
      description={t('description')}
      breadcrumbs={[
        { label: tList('title'), href: customerRoutes.customers(orgSlug) },
        { label: t('createTitle') },
      ]}
    >
      <Card className="max-w-2xl">
        <CardContent className="pt-6">
          <NewCustomerForm orgSlug={orgSlug} />
        </CardContent>
      </Card>
    </PageShell>
  );
}
