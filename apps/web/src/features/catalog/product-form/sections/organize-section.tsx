'use client';

import { CATALOG_LIMITS, TAG_PATTERN, normalizeTag } from '@pravah/catalog';
import { UNIT_CODES, type UnitCode } from '@pravah/kernel';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormContext,
} from '@pravah/ui-web/components/form';
import { Section } from '@pravah/ui-web/components/section';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { useTranslations } from 'next-intl';
import type { CategoryOption } from '../../categories/category-tree';
import { useErrorText } from '../../shared/use-error-text';
import type { ProductFormValues } from '../form-model';

export interface OrganizeSectionProps {
  readonly categories: readonly CategoryOption[];
}

/** Category (from the tree), tags and the unit the product is sold in. */
export function OrganizeSection({ categories }: OrganizeSectionProps) {
  const t = useTranslations('dashboard.catalog.editor.organize');
  const tUnits = useTranslations('dashboard.catalog.units');
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  const categoryOptions = categories.map((category) => ({
    value: category.id,
    label: category.trail,
    keywords: [category.name],
  }));
  const unitOptions = UNIT_CODES.map((code: UnitCode) => ({ value: code, label: tUnits(code) }));

  return (
    <Section variant="card" title={t('title')} headingLevel={2}>
      <FormField
        control={control}
        name="categoryId"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('category')}</FormLabel>
            <FormControl>
              <Combobox
                options={categoryOptions}
                value={field.value}
                onValueChange={field.onChange}
                clearable
                invalid={fieldState.invalid}
                labels={{
                  placeholder: t('categoryPlaceholder'),
                  searchPlaceholder: t('categorySearch'),
                  empty: t('categoryEmpty'),
                  clear: t('categoryClear'),
                }}
              />
            </FormControl>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="tags"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('tags')}</FormLabel>
            <FormControl>
              <TagInput
                value={field.value}
                onChange={(tags) => field.onChange([...new Set(tags.map(normalizeTag))])}
                max={CATALOG_LIMITS.maxTags}
                invalid={fieldState.invalid}
                validate={(tag, existing) => {
                  const normalized = normalizeTag(tag);
                  if (normalized.length > CATALOG_LIMITS.maxTagLength || !TAG_PATTERN.test(normalized)) {
                    return t('tagInvalid');
                  }
                  return existing.includes(normalized) ? t('tagExists') : null;
                }}
                labels={{
                  placeholder: t('tagsPlaceholder'),
                  remove: (tag) => t('removeTag', { tag }),
                  limitReached: (max) => t('tagsLimit', { max }),
                }}
              />
            </FormControl>
            <FormDescription>{t('tagsHint')}</FormDescription>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="unit"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('unit')}</FormLabel>
            <FormControl>
              <SimpleSelect
                options={unitOptions}
                value={field.value}
                onValueChange={(value) => field.onChange(value)}
              />
            </FormControl>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
    </Section>
  );
}
