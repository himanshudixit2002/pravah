'use client';

import type { PreferenceDto } from '@pravah/notifications';
import type { SettingsDto } from '@pravah/organizations';
import type { SelectOption } from '@pravah/ui-web/components/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { BrandForm, type BrandFormProps } from '@/features/company/profile/brand-form';
import { updateMyNotificationPreferences } from '../actions';
import { SettingsProvider, useSettings } from '../settings-context';
import { SETTINGS_TABS, isSettingsTab, type SettingsTab } from '../tabs';
import { AccountClosureCard, type AccountClosureCardProps } from './account-closure-card';
import { BusinessNotificationsForm } from './business-notifications-form';
import { DataExportCard } from './data-export-card';
import { DocumentSeriesForm } from './document-series-form';
import { FiscalYearForm } from './fiscal-year-form';
import { LocaleSettingsForm } from './locale-settings-form';
import { PaymentTermsForm } from './payment-terms-form';
import { PersonalNotificationsForm } from './personal-notifications-form';
import { TaxSettingsForm } from './tax-settings-form';
import { TemplatesForm } from './templates-form';

export interface SettingsViewProps {
  readonly orgSlug: string;
  readonly settings: SettingsDto;
  readonly preferences: readonly PreferenceDto[];
  readonly fiscalYear: string;
  readonly now: string;
  readonly stateOptions: readonly SelectOption[];
  readonly timeZones: readonly string[];
  readonly brand: Omit<BrandFormProps, 'orgSlug'>;
  readonly closure: Omit<AccountClosureCardProps, 'orgSlug'>;
  readonly canExportAudit: boolean;
}

function SettingsTabs(props: SettingsViewProps) {
  const t = useTranslations('dashboard.company.settings.tabs');
  const { settings, save } = useSettings();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get('tab');
  const tab: SettingsTab = isSettingsTab(requested) ? requested : 'series';

  const selectTab = (next: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'series') params.delete('tab');
    else params.set('tab', next);
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ''}` as Route, { scroll: false });
  };

  return (
    <Tabs value={tab} onValueChange={selectTab} className="flex flex-col">
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <TabsList variant="underline" className="min-w-max">
          {SETTINGS_TABS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(key)}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="series">
        <DocumentSeriesForm
          value={settings.documentSeries}
          fiscalYear={props.fiscalYear}
          onSave={(value) => save({ section: 'documentSeries', value })}
        />
      </TabsContent>
      <TabsContent value="fiscal">
        <FiscalYearForm
          value={settings.fiscal}
          fiscalYear={props.fiscalYear}
          onSave={(value) => save({ section: 'fiscal', value })}
        />
      </TabsContent>
      <TabsContent value="tax">
        <TaxSettingsForm
          value={settings.tax}
          stateOptions={props.stateOptions}
          onSave={(value) => save({ section: 'tax', value })}
        />
      </TabsContent>
      <TabsContent value="locale">
        <LocaleSettingsForm
          value={settings.locale}
          timeZones={props.timeZones}
          now={props.now}
          onSave={(value) => save({ section: 'locale', value })}
        />
      </TabsContent>
      <TabsContent value="terms">
        <PaymentTermsForm
          value={settings.paymentTerms}
          onSave={(value) => save({ section: 'paymentTerms', value })}
        />
      </TabsContent>
      <TabsContent value="templates" className="grid gap-6">
        <BrandForm orgSlug={props.orgSlug} {...props.brand} />
        <TemplatesForm
          orgSlug={props.orgSlug}
          value={settings.templates}
          onSave={(value) => save({ section: 'templates', value })}
        />
      </TabsContent>
      <TabsContent value="notifications" className="grid gap-6">
        <BusinessNotificationsForm
          value={settings.notificationPrefs}
          onSave={(value) => save({ section: 'notificationPrefs', value })}
        />
        <PersonalNotificationsForm
          preferences={props.preferences}
          timezone={settings.locale.timezone}
          onSave={(preferences) =>
            updateMyNotificationPreferences({ orgSlug: props.orgSlug, input: { preferences } })
          }
        />
      </TabsContent>
      <TabsContent value="account" className="grid gap-6">
        <DataExportCard orgSlug={props.orgSlug} canExportAudit={props.canExportAudit} />
        <AccountClosureCard orgSlug={props.orgSlug} {...props.closure} />
      </TabsContent>
    </Tabs>
  );
}

/** The settings page body: one tab per section, the selected tab kept in `?tab=`. */
export function SettingsView(props: SettingsViewProps) {
  return (
    <SettingsProvider orgSlug={props.orgSlug} initial={props.settings}>
      <SettingsTabs {...props} />
    </SettingsProvider>
  );
}
