'use client';

import { ATTRIBUTE_KEY_MAX_LENGTH, CATALOG_LIMITS } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFieldArray,
  useFormContext,
} from '@pravah/ui-web/components/form';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { Section } from '@pravah/ui-web/components/section';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useErrorText } from '../../shared/use-error-text';
import type { ProductFormValues } from '../form-model';

/** Free-form facts shoppers compare: "Fabric: Cotton", "Warranty: 1 year". */
export function AttributesSection() {
  const t = useTranslations('dashboard.catalog.editor.attributes');
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'attributes', keyName: 'key' });
  return (
    <Section variant="card" title={t('title')} description={t('description')}>
      {fields.length > 0 ? (
        <div className="flex flex-col gap-3">
          {fields.map((field, index) => (
            <div key={field.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-start gap-2">
              <FormField
                control={control}
                name={`attributes.${index}.key`}
                render={({ field: input }) => (
                  <FormItem className="gap-1">
                    <FormLabel className={index > 0 ? 'sr-only' : undefined}>{t('name')}</FormLabel>
                    <FormControl>
                      <Input {...input} maxLength={ATTRIBUTE_KEY_MAX_LENGTH} placeholder={t('namePlaceholder')} />
                    </FormControl>
                    <FormMessage t={errorText} />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name={`attributes.${index}.value`}
                render={({ field: input }) => (
                  <FormItem className="gap-1">
                    <FormLabel className={index > 0 ? 'sr-only' : undefined}>{t('value')}</FormLabel>
                    <FormControl>
                      <Input
                        {...input}
                        maxLength={CATALOG_LIMITS.maxAttributeLength}
                        placeholder={t('valuePlaceholder')}
                      />
                    </FormControl>
                    <FormMessage t={errorText} />
                  </FormItem>
                )}
              />
              <IconButton
                type="button"
                variant="ghost"
                label={t('remove', { number: index + 1 })}
                className={index === 0 ? 'mt-7' : undefined}
                onClick={() => remove(index)}
              >
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </div>
      ) : null}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leadingIcon={<Plus />}
          disabled={fields.length >= CATALOG_LIMITS.maxAttributes}
          onClick={() => append({ key: '', value: '' })}
        >
          {t('add')}
        </Button>
      </div>
    </Section>
  );
}
