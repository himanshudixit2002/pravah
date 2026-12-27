import { Button } from '@pravah/ui-web/components/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Building, ChevronRight, Plus } from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { roleLabelKey } from '@/components/dashboard/roles';
import { PublicHeader } from '@/components/shell/public-header';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { ROUTES } from '@/lib/routing/paths';
import { dashboardBase } from '@/navigation/dashboard';
import { userQuery } from '@/server/query';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.orgPicker');
  return { title: t('title'), robots: { index: false } };
}

/**
 * `/app`: the way into the dashboard. One membership goes straight to it, several show a picker,
 * none offers onboarding (a customer-only account) or the account area.
 */
export default async function OrganizationPickerPage() {
  const organizations = await userQuery(ROUTES.dashboardPicker, ({ container, ctx }) =>
    container.organizations.queries.listMyOrganizations.execute(ctx),
  );
  const [only] = organizations;
  if (organizations.length === 1 && only) redirect(dashboardBase(only.slug) as Route);
  const [t, tRoles] = await Promise.all([
    getTranslations('dashboard.orgPicker'),
    getTranslations('dashboard.roles'),
  ]);
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-10">
        {organizations.length === 0 ? (
          <EmptyPageState
            icon={<Building />}
            title={t('emptyTitle')}
            description={t('emptyDescription')}
            action={
              <Button asChild leadingIcon={<Plus />}>
                <Link href={ROUTES.onboarding as Route}>{t('createBusiness')}</Link>
              </Button>
            }
            secondaryAction={
              <Button asChild variant="ghost">
                <Link href={ROUTES.account as Route}>{t('goToAccount')}</Link>
              </Button>
            }
          />
        ) : (
          <>
            <header className="mb-6 space-y-1">
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                {t('title')}
              </h1>
              <p className="text-muted-foreground">{t('description')}</p>
            </header>
            <ul className="grid gap-3">
              {organizations.map((org) => (
                <li key={org.organizationId}>
                  <Link
                    href={dashboardBase(org.slug) as Route}
                    className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Card hoverLift className="flex items-center justify-between gap-4 p-1">
                      <CardHeader className="p-4">
                        <CardTitle className="text-base">{org.displayName}</CardTitle>
                        <CardDescription>
                          {t('role', { role: tRoles(roleLabelKey(org.roleKey)) })}
                        </CardDescription>
                      </CardHeader>
                      <ChevronRight
                        aria-hidden="true"
                        className="mr-4 size-5 text-muted-foreground"
                      />
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
