'use client';

import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { Check, Store, UtensilsCrossed, Wrench } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import {
  BUSINESS_TYPES,
  MAX_CATEGORIES,
  categoriesForType,
  categoriesOf,
  isBusinessType,
  type BusinessType,
} from '../lib/taxonomy';
import { BusinessStepSchema, type BusinessStepOutput, type BusinessStepValues } from '../schemas';
import { OnboardingFormMessage } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

const ICONS: Record<BusinessType, ReactNode> = {
  retail: <Store aria-hidden="true" />,
  food_beverage: <UtensilsCrossed aria-hidden="true" />,
  services: <Wrench aria-hidden="true" />,
};

const FIELDS = ['businessType', 'categoryKeys'] as const;

export interface BusinessStepProps {
  readonly value: BusinessStepValues;
  readonly onSave: StepSave<BusinessStepOutput>;
  readonly onBack?: () => void;
  readonly submitLabel?: string;
}

/** Business type (retail, food and beverage, services) and up to three categories of it. */
export function BusinessStep({ value, onSave, onBack, submitLabel }: BusinessStepProps) {
  const t = useTranslations('onboarding.business');
  const form = useZodForm({ schema: BusinessStepSchema, defaultValues: value });
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, onSave);
  const type = form.watch('businessType');
  const selected = form.watch('categoryKeys');

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="businessType"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('typeLabel')}</FormLabel>
            <RadioGroup
              value={field.value}
              onValueChange={(next) => {
                field.onChange(next);
                if (isBusinessType(next)) {
                  form.setValue(
                    'categoryKeys',
                    categoriesForType(next, form.getValues('categoryKeys')),
                  );
                }
              }}
              aria-label={t('typeLabel')}
              className="grid gap-3"
            >
              {BUSINESS_TYPES.map((key) => (
                <RadioCard
                  key={key}
                  value={key}
                  icon={ICONS[key]}
                  title={t(`types.${key}`)}
                  description={t(`typeDescriptions.${key}`)}
                />
              ))}
            </RadioGroup>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      {isBusinessType(type) ? (
        <FormField
          control={form.control}
          name="categoryKeys"
          render={({ field }) => (
            <FormItem>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">{t('categoriesLabel')}</legend>
                <p className="text-xs text-muted-foreground">{t('categoriesHint')}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {categoriesOf(type).map((key) => {
                    const checked = selected.includes(key);
                    const full = !checked && selected.length >= MAX_CATEGORIES;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        disabled={full}
                        onClick={() =>
                          field.onChange(
                            checked ? selected.filter((k) => k !== key) : [...selected, key],
                          )
                        }
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm outline-none pointer-coarse:min-h-11',
                          'transition-[background-color,border-color,color] duration-fast ease-standard',
                          'focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card hover:border-ring/60',
                        )}
                      >
                        {checked ? <Check aria-hidden="true" className="size-3.5" /> : null}
                        {t(`categories.${key}`)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <OnboardingFormMessage />
            </FormItem>
          )}
        />
      ) : null}
      <StepActions onBack={onBack} pending={pending} submitLabel={submitLabel} />
    </Form>
  );
}
