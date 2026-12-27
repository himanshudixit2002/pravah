'use client';

import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  type ErrorTranslator,
  type UseFormReturn,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import {
  ACCOUNTING_TREATMENTS,
  ON_REFUND_POLICIES,
  STACKING_MODES,
} from '@/features/rewards/model/contracts';
import { type CampaignSettingsForm } from '../model/settings-form';
import { type BuilderOptions } from './builder-options';

export interface SettingsPanelProps {
  readonly form: UseFormReturn<CampaignSettingsForm>;
  readonly options: BuilderOptions;
  readonly currency: string;
  readonly translateError: ErrorTranslator;
  readonly readOnly: boolean;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const MONDAY = Date.UTC(2024, 0, 1);
const FALLBACK_ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

function supportedTimeZones(): readonly string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
  const zones = intl.supportedValuesOf?.('timeZone') ?? FALLBACK_ZONES;
  return zones.includes('Asia/Kolkata') ? zones : ['Asia/Kolkata', ...zones];
}

function Group({ title, description, children }: { readonly title: string; readonly description: string; readonly children: ReactNode }) {
  return (
    <section className="grid gap-4 rounded-2xl border p-4 sm:p-5">
      <header>
        <h3 className="font-display text-base font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </header>
      {children}
    </section>
  );
}

/**
 * The campaign's settings: schedule and time zone, active days and hours, budget and caps,
 * eligibility (branches, products, categories, segments), stacking and priority, accounting and
 * refund handling, terms, jurisdiction and the no-purchase-necessary route.
 */
export function SettingsPanel({ form, options, currency, translateError, readOnly }: SettingsPanelProps) {
  const t = useTranslations('dashboard.growth.builder.settings');
  const tf = useTranslations('dashboard.growth.builder.fields');
  const locale = useLocale();
  const zones = useMemo(() => supportedTimeZones().map((zone) => ({ value: zone, label: zone })), []);
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }), [locale]);
  const hoursEnabled = form.watch('hoursEnabled');
  const comboLabels = {
    placeholder: t('everyone'),
    searchPlaceholder: tf('search'),
    empty: tf('noMatches'),
    clear: tf('clear'),
    remove: (label: string) => tf('remove', { label }),
    selectedCount: (count: number) => tf('selected', { count }),
  };

  const capField = (name: 'issuanceCap' | 'perCustomerLimit' | 'perDayLimit') => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t(`${name}.label`)}</FormLabel>
          <FormControl>
            <Input {...field} inputMode="numeric" placeholder={t('noLimit')} />
          </FormControl>
          <FormDescription>{t(`${name}.hint`)}</FormDescription>
          <FormMessage t={translateError} />
        </FormItem>
      )}
    />
  );

  const eligibilityField = (name: 'branchIds' | 'productIds' | 'categoryIds' | 'segmentIds', entity: keyof BuilderOptions) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t(`eligibility.${name}`)}</FormLabel>
          <FormControl>
            <Combobox
              multi
              options={options[entity].map((option) => ({ value: option.id, label: option.label, description: option.hint }))}
              value={field.value}
              onValueChange={field.onChange}
              labels={{ ...comboLabels, empty: tf(`empty.${entity}`) }}
            />
          </FormControl>
          <FormMessage t={translateError} />
        </FormItem>
      )}
    />
  );

  return (
    <fieldset disabled={readOnly} className="grid gap-4 lg:grid-cols-2">
      <Group title={t('schedule.title')} description={t('schedule.description')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="startsAt"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('schedule.startsAt')}</FormLabel>
                <FormControl>
                  <Input {...field} type="datetime-local" />
                </FormControl>
                <FormMessage t={translateError} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="endsAt"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('schedule.endsAt')}</FormLabel>
                <FormControl>
                  <Input {...field} type="datetime-local" />
                </FormControl>
                <FormDescription>{t('schedule.endsAtHint')}</FormDescription>
                <FormMessage t={translateError} />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="timezone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('schedule.timezone')}</FormLabel>
              <FormControl>
                <Combobox
                  options={zones}
                  value={field.value}
                  onValueChange={(zone) => field.onChange(zone ?? 'Asia/Kolkata')}
                  labels={{ ...comboLabels, placeholder: tf('choose') }}
                />
              </FormControl>
              <FormMessage t={translateError} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="activeDays"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('schedule.activeDays')}</FormLabel>
              <div role="group" aria-label={t('schedule.activeDays')} className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((day) => {
                  const on = field.value.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        field.onChange(on ? field.value.filter((d) => d !== day) : [...field.value, day].sort((a, b) => a - b))
                      }
                      className="min-h-9 min-w-11 rounded-md border px-2 text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
                    >
                      {weekday.format(new Date(MONDAY + (day - 1) * 86_400_000))}
                    </button>
                  );
                })}
              </div>
              <FormDescription>{t('schedule.activeDaysHint')}</FormDescription>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="hoursEnabled"
          render={({ field }) => (
            <FormItem>
              <Switch checked={field.value} onCheckedChange={field.onChange} label={t('schedule.hoursEnabled')} description={t('schedule.hoursHint')} />
            </FormItem>
          )}
        />
        {hoursEnabled ? (
          <div className="grid grid-cols-2 gap-4">
            {(['hoursFrom', 'hoursTo'] as const).map((name) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t(`schedule.${name}`)}</FormLabel>
                    <FormControl>
                      <Input {...field} type="time" />
                    </FormControl>
                    <FormMessage t={translateError} />
                  </FormItem>
                )}
              />
            ))}
          </div>
        ) : null}
      </Group>

      <Group title={t('limits.title')} description={t('limits.description')}>
        <FormField
          control={form.control}
          name="budget"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('limits.budget')}</FormLabel>
              <FormControl>
                <MoneyInput value={field.value} onValueChange={field.onChange} currency={currency} locale={locale} placeholder={t('noLimit')} />
              </FormControl>
              <FormDescription>{t('limits.budgetHint')}</FormDescription>
              <FormMessage t={translateError} />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {capField('issuanceCap')}
          {capField('perCustomerLimit')}
          {capField('perDayLimit')}
        </div>
      </Group>

      <Group title={t('eligibility.title')} description={t('eligibility.description')}>
        {eligibilityField('branchIds', 'branches')}
        {eligibilityField('segmentIds', 'segments')}
        {eligibilityField('categoryIds', 'categories')}
        {eligibilityField('productIds', 'products')}
      </Group>

      <Group title={t('stacking.title')} description={t('stacking.description')}>
        <FormField
          control={form.control}
          name="stacking"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('stacking.mode')}</FormLabel>
              <RadioGroup value={field.value} onValueChange={field.onChange} className="grid gap-2">
                {STACKING_MODES.map((mode) => (
                  <RadioCard key={mode} value={mode} title={t(`stacking.modes.${mode}.title`)} description={t(`stacking.modes.${mode}.description`)} />
                ))}
              </RadioGroup>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="priority"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('stacking.priority')}</FormLabel>
              <FormControl>
                <Input {...field} inputMode="numeric" />
              </FormControl>
              <FormDescription>{t('stacking.priorityHint')}</FormDescription>
              <FormMessage t={translateError} />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="accountingTreatment"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('accounting.label')}</FormLabel>
                <SimpleSelect
                  value={field.value}
                  onValueChange={field.onChange}
                  options={ACCOUNTING_TREATMENTS.map((value) => ({ value, label: t(`accounting.${value}`) }))}
                />
                <FormDescription>{t('accounting.hint')}</FormDescription>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="onRefund"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('refund.label')}</FormLabel>
                <SimpleSelect
                  value={field.value}
                  onValueChange={field.onChange}
                  options={ON_REFUND_POLICIES.map((value) => ({ value, label: t(`refund.${value}`) }))}
                />
                <FormDescription>{t('refund.hint')}</FormDescription>
              </FormItem>
            )}
          />
        </div>
      </Group>

      <Group title={t('terms.title')} description={t('terms.description')}>
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('terms.summary')}</FormLabel>
              <FormControl>
                <Textarea {...field} rows={2} />
              </FormControl>
              <FormMessage t={translateError} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="terms"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('terms.terms')}</FormLabel>
              <FormControl>
                <Textarea {...field} rows={6} />
              </FormControl>
              <FormDescription>{t('terms.termsHint')}</FormDescription>
              <FormMessage t={translateError} />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="jurisdiction"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('terms.jurisdiction')}</FormLabel>
                <FormControl>
                  <Input {...field} autoCapitalize="characters" />
                </FormControl>
                <FormDescription>{t('terms.jurisdictionHint')}</FormDescription>
                <FormMessage t={translateError} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="noPurchaseRoute"
            render={({ field }) => (
              <FormItem>
                <Switch checked={field.value} onCheckedChange={field.onChange} label={t('terms.noPurchaseRoute')} description={t('terms.noPurchaseRouteHint')} />
              </FormItem>
            )}
          />
        </div>
      </Group>
    </fieldset>
  );
}
