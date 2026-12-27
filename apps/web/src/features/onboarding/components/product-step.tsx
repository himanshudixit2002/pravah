'use client';

import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Tabs, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { useLocale, useTranslations } from 'next-intl';
import { GST_SLABS, ProductStepSchema, type ProductStepOutput } from '../schemas';
import { OnboardingFormMessage } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

const FIELDS = [
  'name',
  'type',
  'priceMinor',
  'taxRateBasisPoints',
  'isTaxInclusive',
  'hsnSac',
] as const;

export interface ProductStepProps {
  readonly onSave: StepSave<ProductStepOutput>;
  readonly onBack: () => void;
  readonly onSkip: () => void;
}

/** One product or service in a few fields; the full editor (variants, images) is in the catalog. */
export function ProductStep({ onSave, onBack, onSkip }: ProductStepProps) {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  const form = useZodForm({
    schema: ProductStepSchema,
    defaultValues: {
      name: '',
      type: 'product',
      priceMinor: '',
      taxRateBasisPoints: 500,
      isTaxInclusive: true,
      hsnSac: '',
    },
  });
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, onSave);
  const gstOptions = GST_SLABS.map((rate) => ({
    value: String(rate),
    label: rate === 0 ? t('product.gstExempt') : `${rate / 100}%`,
  }));

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="type"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('product.type')}</FormLabel>
            <Tabs
              value={field.value}
              onValueChange={(next) => field.onChange(next === 'service' ? 'service' : 'product')}
            >
              <TabsList variant="segment" aria-label={t('product.type')}>
                <TabsTrigger value="product">{t('product.types.product')}</TabsTrigger>
                <TabsTrigger value="service">{t('product.types.service')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('product.name')}</FormLabel>
            <FormControl>
              <Input placeholder={t('product.namePlaceholder')} {...field} />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <div className="grid gap-5 @lg:grid-cols-2">
        <FormField
          control={form.control}
          name="priceMinor"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('product.price')}</FormLabel>
              <FormControl>
                <MoneyInput
                  ref={field.ref}
                  name={field.name}
                  value={field.value === '' ? null : field.value}
                  onValueChange={(minor) => field.onChange(minor ?? '')}
                  onBlur={field.onBlur}
                  locale={locale}
                  invalid={fieldState.invalid}
                />
              </FormControl>
              <OnboardingFormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="taxRateBasisPoints"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('product.gstRate')}</FormLabel>
              <FormControl>
                <SimpleSelect
                  options={gstOptions}
                  value={String(field.value)}
                  onValueChange={(next) => field.onChange(Number(next))}
                />
              </FormControl>
              <OnboardingFormMessage />
            </FormItem>
          )}
        />
      </div>
      <FormField
        control={form.control}
        name="isTaxInclusive"
        render={({ field }) => (
          <FormItem className="gap-0">
            <Checkbox
              label={t('product.taxInclusive')}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              name={field.name}
            />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="hsnSac"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('product.hsn')}</FormLabel>
            <FormControl>
              <Input inputMode="numeric" maxLength={8} className="max-w-40" {...field} />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <StepActions onBack={onBack} onSkip={onSkip} pending={pending} submitLabel={t('nav.save')} />
    </Form>
  );
}
