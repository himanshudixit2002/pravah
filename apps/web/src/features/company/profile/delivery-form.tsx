'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { DELIVERY_MODES, type DeliverySettings } from '@pravah/organizations';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@pravah/ui-web/components/form';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { updateSettings } from '@/features/settings/actions';
import { SectionFormCard } from '@/features/settings/components/section-form-card';
import { applyActionError, stripPrefixes } from '../shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '../shared/form-errors';

/** Fees are stored as integer minor units (paise); the form edits them as MoneyInput strings. */
const MinorUnitsSchema = z.string().regex(/^\d{1,12}$/).nullable();

const DeliveryFormSchema = z.object({
  mode: z.enum(DELIVERY_MODES),
  serviceAreas: z.array(z.string().trim().min(1).max(100)).max(50),
  deliveryFee: MinorUnitsSchema,
  minimumOrder: MinorUnitsSchema,
});
type DeliveryFormValues = z.infer<typeof DeliveryFormSchema>;

function toValues(delivery: DeliverySettings): DeliveryFormValues {
  return {
    mode: delivery.mode,
    serviceAreas: [...delivery.serviceAreas],
    deliveryFee: String(delivery.deliveryFeeMinor),
    minimumOrder: String(delivery.minimumOrderMinor),
  };
}

const FIELD_FOR_PATH: Readonly<Record<string, string>> = {
  deliveryFeeMinor: 'deliveryFee',
  minimumOrderMinor: 'minimumOrder',
};

/**
 * How customers order from the storefront (enquiry only, pay at the store, pay on delivery, pay
 * online), where the business delivers and what delivery costs. Stored in the settings'
 * `delivery` section, which the public storefront reads.
 */
export function DeliveryForm({
  orgSlug,
  delivery,
  settingsVersion,
}: {
  readonly orgSlug: string;
  readonly delivery: DeliverySettings;
  readonly settingsVersion: number;
}) {
  const t = useTranslations('dashboard.company.delivery');
  const tCommon = useTranslations('dashboard.company.common');
  const te = useFormErrorTranslator();
  const locale = useLocale();
  const form = useForm({
    resolver: zodResolver(DeliveryFormSchema, KEYED_ERRORS),
    defaultValues: toValues(delivery),
    mode: 'onTouched',
  });

  const submit = async (values: DeliveryFormValues) => {
    const result = await updateSettings({
      orgSlug,
      input: {
        section: 'delivery',
        expectedVersion: settingsVersion,
        value: {
          mode: values.mode,
          serviceAreas: values.serviceAreas,
          deliveryFeeMinor: Number(values.deliveryFee ?? '0'),
          minimumOrderMinor: Number(values.minimumOrder ?? '0'),
          currency: delivery.currency,
        },
      },
    });
    if (result.ok) {
      form.reset(toValues(result.data.delivery));
      toast.success(tCommon('saved'));
      return;
    }
    const strip = stripPrefixes('input.value.', 'delivery.');
    applyActionError(form.setError, result.error, {
      mapPath: (path) => {
        const field = strip(path);
        return field === null ? null : (FIELD_FOR_PATH[field] ?? field);
      },
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <FormField
          control={form.control}
          name="mode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('mode')}</FormLabel>
              <RadioGroup value={field.value} onValueChange={field.onChange} className="grid gap-3 md:grid-cols-2">
                {DELIVERY_MODES.map((mode) => (
                  <RadioCard key={mode} value={mode} title={t(`modes.${mode}`)} description={t(`modeHints.${mode}`)} />
                ))}
              </RadioGroup>
              <FormMessage t={te} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="serviceAreas"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('serviceAreas')}</FormLabel>
              <FormControl>
                <TagInput
                  value={field.value}
                  onChange={(tags) => field.onChange(tags)}
                  max={50}
                  invalid={fieldState.invalid}
                  labels={{
                    placeholder: t('serviceAreasPlaceholder'),
                    remove: (tag) => t('removeArea', { area: tag }),
                    limitReached: (max) => t('areasLimit', { max }),
                  }}
                />
              </FormControl>
              <p className="text-xs text-muted-foreground">{t('serviceAreasHint')}</p>
              <FormMessage t={te} />
            </FormItem>
          )}
        />
        <div className="grid gap-5 md:grid-cols-2">
          {(['deliveryFee', 'minimumOrder'] as const).map((key) => (
            <FormField
              key={key}
              control={form.control}
              name={key}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t(key)}</FormLabel>
                  <FormControl>
                    <MoneyInput
                      value={field.value}
                      onValueChange={(minor) => field.onChange(minor)}
                      onBlur={field.onBlur}
                      currency={delivery.currency}
                      locale={locale}
                    />
                  </FormControl>
                  <FormMessage t={te} />
                </FormItem>
              )}
            />
          ))}
        </div>
      </SectionFormCard>
    </Form>
  );
}
