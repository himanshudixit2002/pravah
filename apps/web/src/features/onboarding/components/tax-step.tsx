'use client';

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Info } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type Messages } from '@/i18n/messages';
import { normalizeTaxId, panOfGstin, stateCodeOfGstin } from '../lib/tax-ids';
import { type WizardTax } from '../lib/view';
import { TaxStepSchema, type TaxStepOutput } from '../schemas';
import { OnboardingFormMessage } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

type StateKey = keyof Messages['onboarding']['address']['states'];

const FIELDS = ['gstin', 'pan'] as const;

export interface TaxStepProps {
  readonly tax: WizardTax;
  readonly onSave: StepSave<TaxStepOutput>;
  readonly onBack: () => void;
  readonly onSkip: () => void;
}

/** GSTIN and PAN, both optional: format-checked now, verified later through an adapter. */
export function TaxStep({ tax, onSave, onBack, onSkip }: TaxStepProps) {
  const t = useTranslations('onboarding');
  const form = useZodForm({
    schema: TaxStepSchema,
    defaultValues: { gstin: tax.gstin ?? '', pan: tax.pan ?? '' },
  });
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, onSave);
  const stateCode = stateCodeOfGstin(form.watch('gstin'));

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="gstin"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('tax.gstin')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                maxLength={15}
                autoCapitalize="characters"
                spellCheck={false}
                className="font-mono uppercase"
                onChange={(event) => {
                  const gstin = normalizeTaxId(event.target.value);
                  field.onChange(gstin);
                  const pan = panOfGstin(gstin);
                  if (pan && form.getValues('pan') === '') form.setValue('pan', pan);
                }}
              />
            </FormControl>
            <FormDescription>
              {stateCode
                ? // reason: `stateCodeOfGstin` returns only GST state codes, each labelled.
                  t('tax.state', { state: t(`address.states.${stateCode as StateKey}`) })
                : t('tax.gstinHint')}
            </FormDescription>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="pan"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('tax.pan')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                maxLength={10}
                autoCapitalize="characters"
                spellCheck={false}
                className="font-mono uppercase"
                onChange={(event) => field.onChange(normalizeTaxId(event.target.value))}
              />
            </FormControl>
            <FormDescription>{t('tax.panHint')}</FormDescription>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <p className="flex items-start gap-2 rounded-lg bg-info/10 p-3 text-sm text-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
        {t('tax.verifiedLater')}
      </p>
      <StepActions onBack={onBack} onSkip={onSkip} pending={pending} submitLabel={t('nav.save')} />
    </Form>
  );
}
