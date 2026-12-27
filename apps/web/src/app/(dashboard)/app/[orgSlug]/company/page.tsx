import { Badge, Button } from '@pravah/ui-web';
import { BadgeCheck, Building2 } from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { DefaultHoursCard } from '@/features/company/branches/default-hours-card';
import { BrandForm } from '@/features/company/profile/brand-form';
import { DeliveryForm } from '@/features/company/profile/delivery-form';
import { ProfileForm } from '@/features/company/profile/profile-form';
import { loadCompanyPage } from '@/features/company/server/load-company';
import { VerificationCard } from '@/features/company/verification/verification-card';
import { dashboardBase } from '@/navigation/dashboard';
import { getPublicFileUrl } from '@/server/query';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.company.profile');
  return { title: t('pageTitle') };
}

/**
 * `/app/[orgSlug]/company`: profile, contact and social links, brand, delivery options and
 * service areas, the main branch's hours and holidays, and the verified badge (`organization.manage`).
 */
export default async function CompanyPage({ params }: PageProps<'/app/[orgSlug]/company'>) {
  const { orgSlug } = await params;
  const [data, t] = await Promise.all([
    loadCompanyPage(orgSlug),
    getTranslations('dashboard.company.profile'),
  ]);
  const { organization, settings, defaultBranch, verification, timeZone } = data;
  const logo = organization.logoFileId ? await getPublicFileUrl(organization.logoFileId) : null;
  return (
    <PageShell
      title={t('pageTitle')}
      description={t('pageDescription')}
      badge={
        organization.verifiedAt ? (
          <Badge variant="success" icon={<BadgeCheck aria-hidden="true" />}>
            {t('verifiedBadge')}
          </Badge>
        ) : null
      }
      actions={
        <Button asChild variant="outline" leadingIcon={<Building2 />}>
          <Link href={`${dashboardBase(orgSlug)}/company/branches` as Route}>{t('branchesLink')}</Link>
        </Button>
      }
    >
      <div className="grid gap-6">
        <ProfileForm orgSlug={orgSlug} organization={organization} />
        <BrandForm
          orgSlug={orgSlug}
          version={organization.version}
          brandColor={organization.brandColor}
          logoFileId={organization.logoFileId}
          logoUrl={logo?.url ?? null}
        />
        <DeliveryForm orgSlug={orgSlug} delivery={settings.delivery} settingsVersion={settings.version} />
        {defaultBranch ? (
          <DefaultHoursCard orgSlug={orgSlug} branch={defaultBranch} timeZone={timeZone} />
        ) : null}
        <VerificationCard
          orgSlug={orgSlug}
          verifiedAt={organization.verifiedAt}
          latest={verification}
          timeZone={timeZone}
        />
      </div>
    </PageShell>
  );
}
