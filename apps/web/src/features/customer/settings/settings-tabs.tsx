import 'server-only';
import { DELETION_GRACE_DAYS } from '@pravah/identity-access';
import { Badge } from '@pravah/ui-web/components/badge';
import { Section } from '@pravah/ui-web/components/section';
import { Mail, Phone, Store } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { userQuery } from '@/server/query';
import { getAccountFormat } from '../shared/account-format';
import { accountPaths, storefrontPath } from '../shared/paths';
import { LinkBusinessForm } from './components/link-business-form';
import { PasswordForm } from './components/password-form';
import { PreferencesForm } from './components/preferences-form';
import { DataExportCard, DeleteAccountCard } from './components/privacy-cards';
import { ProfileForm } from './components/profile-form';
import { SessionsList } from './components/sessions-list';
import { TwoFactorSection } from './components/two-factor-section';
import { deletionView, toSessionRows, type SettingsTab } from './model';
import {
  loadBusinessesTab,
  loadPrivacyTab,
  loadProfileTab,
  loadSecurityTab,
} from './server/load';

const CARD = 'p-4 sm:p-6';

/** Time zones offered by the preferences form; computed here so server and browser agree. */
function supportedTimeZones(current: string): string[] {
  const zones = Intl.supportedValuesOf('timeZone');
  return zones.includes(current) ? zones : [current, ...zones];
}

async function ProfileTab() {
  const [data, t] = await Promise.all([
    userQuery(accountPaths.settings, loadProfileTab),
    getTranslations('customer.settings'),
  ]);
  return (
    <div className="grid gap-6">
      <Section
        variant="card"
        className={CARD}
        title={t('profile.title')}
        description={t('profile.description')}
      >
        <ProfileForm profile={data.profile} avatarUrl={data.avatarUrl} />
      </Section>
      <Section
        variant="card"
        className={CARD}
        title={t('preferences.title')}
        description={t('preferences.description')}
      >
        <PreferencesForm
          preferences={data.preferences}
          timeZones={supportedTimeZones(data.preferences.timezone)}
        />
      </Section>
    </div>
  );
}

async function SecurityTab() {
  const [data, t, format] = await Promise.all([
    userQuery(accountPaths.settings, loadSecurityTab),
    getTranslations('customer.settings'),
    getAccountFormat(),
  ]);
  const addedOn = Object.fromEntries(
    data.factors.flatMap((factor) =>
      factor.createdAt ? [[factor.id, format.date(factor.createdAt)] as const] : [],
    ),
  );
  return (
    <div className="grid gap-6">
      <Section
        variant="card"
        className={CARD}
        title={t('password.title')}
        description={
          data.signInEmail
            ? t('password.descriptionEmail', { email: data.signInEmail })
            : t('password.description')
        }
      >
        <PasswordForm />
      </Section>
      <Section
        variant="card"
        className={CARD}
        title={t('twoFactor.title')}
        description={t('twoFactor.description')}
      >
        <TwoFactorSection factors={data.factors} addedOn={addedOn} />
      </Section>
      <Section
        variant="card"
        className={CARD}
        title={t('sessions.title')}
        description={t('sessions.description')}
      >
        <SessionsList sessions={toSessionRows(data.sessions, format)} />
      </Section>
    </div>
  );
}

async function BusinessesTab() {
  const [data, t, format] = await Promise.all([
    userQuery(accountPaths.settings, loadBusinessesTab),
    getTranslations('customer.settings'),
    getAccountFormat(),
  ]);
  return (
    <div className="grid gap-6">
      <Section
        variant="card"
        className={CARD}
        title={t('linked.title')}
        description={t('linked.description')}
      >
        {data.linked.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('linked.empty')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.linked.map((business) => (
              <li key={business.organizationId} className="flex flex-wrap items-center gap-3 p-3">
                <Store aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <Link
                    href={storefrontPath(business.organizationSlug) as Route}
                    className="text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {business.organizationName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {t('linked.since', { date: format.date(business.linkedAt) })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data.contacts.length > 0 ? (
          <div className="grid gap-2">
            <h3 className="text-sm font-medium">{t('linked.contacts')}</h3>
            <ul className="flex flex-wrap gap-2">
              {data.contacts.map((contact) => (
                <li key={`${contact.type}:${contact.masked}`}>
                  <Badge
                    variant="outline"
                    icon={contact.type === 'phone' ? <Phone /> : <Mail />}
                  >
                    {contact.masked}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>
      <Section
        variant="card"
        className={CARD}
        title={t('link.title')}
        description={t('link.description')}
      >
        <LinkBusinessForm />
      </Section>
    </div>
  );
}

async function PrivacyTab() {
  const [data, t, format] = await Promise.all([
    userQuery(accountPaths.settings, loadPrivacyTab),
    getTranslations('customer.settings'),
    getAccountFormat(),
  ]);
  const deletion = deletionView(data.profile, format.now);
  const job = data.dataExport.kind === 'none' ? null : data.dataExport.job;
  return (
    <div className="grid gap-6">
      <Section variant="card" className={CARD} title={t('export.title')}>
        <DataExportCard
          view={data.dataExport}
          requestedOn={job ? format.dateTime(job.requestedAt) : null}
          completedOn={job?.completedAt ? format.dateTime(job.completedAt) : null}
          downloadUrl={data.downloadUrl}
        />
      </Section>
      <Section variant="card" className={CARD} title={t('deletion.title')}>
        <DeleteAccountCard
          deletion={deletion}
          scheduledOn={deletion.scheduledFor ? format.longDate(deletion.scheduledFor) : null}
          graceDays={DELETION_GRACE_DAYS}
        />
      </Section>
    </div>
  );
}

/** The active section's content; each loads its own data inside the page's Suspense boundary. */
export function SettingsTabContent({ tab }: { readonly tab: SettingsTab }) {
  switch (tab) {
    case 'profile':
      return <ProfileTab />;
    case 'security':
      return <SecurityTab />;
    case 'businesses':
      return <BusinessesTab />;
    case 'privacy':
      return <PrivacyTab />;
  }
}
