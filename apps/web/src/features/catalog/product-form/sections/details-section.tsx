'use client';

import { CATALOG_LIMITS } from '@pravah/catalog';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormContext,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { Section } from '@pravah/ui-web/components/section';
import { Package, Wrench } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useErrorText } from '../../shared/use-error-text';
import type { ProductFormValues } from '../form-model';
import { MarkdownEditor } from '../markdown-editor';

/** Name, kind (goods or service), web address and the rich description. */
export function DetailsSection() {
  const t = useTranslations('dashboard.catalog.editor');
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  return (
    <Section variant="card" title={t('details.title')} description={t('details.description')}>
      <FormField
        control={control}
        name="type"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('details.type')}</FormLabel>
            <FormControl>
              <RadioGroup
                value={field.value}
                onValueChange={field.onChange}
                className="grid gap-3 sm:grid-cols-2"
              >
                <RadioCard
                  value="product"
                  icon={<Package />}
                  title={t('details.types.product')}
                  description={t('details.types.productHint')}
                />
                <RadioCard
                  value="service"
                  icon={<Wrench />}
                  title={t('details.types.service')}
                  description={t('details.types.serviceHint')}
                />
              </RadioGroup>
            </FormControl>
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('details.name')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoComplete="off"
                maxLength={CATALOG_LIMITS.maxNameLength}
                placeholder={t('details.namePlaceholder')}
              />
            </FormControl>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="slug"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('details.slug')}</FormLabel>
            <FormControl>
              <Input
                {...field}
                autoComplete="off"
                inputMode="url"
                placeholder={t('details.slugPlaceholder')}
                onChange={(event) => field.onChange(event.target.value.toLowerCase())}
              />
            </FormControl>
            <FormDescription>{t('details.slugHint')}</FormDescription>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('details.descriptionLabel')}</FormLabel>
            <FormControl>
              <MarkdownEditor
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                maxLength={CATALOG_LIMITS.maxDescriptionLength}
                aria-invalid={fieldState.invalid}
              />
            </FormControl>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
    </Section>
  );
}
