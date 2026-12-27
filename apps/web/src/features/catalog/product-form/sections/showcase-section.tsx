'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import { FormField, useFormContext, useWatch } from '@pravah/ui-web/components/form';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { Section } from '@pravah/ui-web/components/section';
import { Switch } from '@pravah/ui-web/components/switch';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { windowState, type CollectionOption } from '../../collections/collection-window';
import { catalogRoutes } from '../../routes';
import type { ProductFormValues } from '../form-model';

/** Draft or active: drafts are hidden from sales screens and the marketplace. */
export function StatusSection() {
  const t = useTranslations('dashboard.catalog.editor.status');
  const { control } = useFormContext<ProductFormValues>();
  return (
    <Section variant="card" title={t('title')}>
      <FormField
        control={control}
        name="status"
        render={({ field }) => (
          <RadioGroup value={field.value} onValueChange={field.onChange} aria-label={t('title')}>
            <RadioCard value="active" title={t('active')} description={t('activeHint')} />
            <RadioCard value="draft" title={t('draft')} description={t('draftHint')} />
          </RadioGroup>
        )}
      />
    </Section>
  );
}

export interface ShowcaseSectionProps {
  readonly orgSlug: string;
  readonly canPublish: boolean;
  /** The plan includes featured products and collections. */
  readonly showcase: boolean;
  readonly collections: readonly CollectionOption[];
  readonly timeZone: string;
  readonly now: string;
}

const STATE_BADGE = {
  always: 'secondary',
  live: 'success',
  scheduled: 'info',
  ended: 'outline',
} as const;

/** The marketplace switch, the featured flag and collection membership. */
export function ShowcaseSection({
  orgSlug,
  canPublish,
  showcase,
  collections,
  timeZone,
  now,
}: ShowcaseSectionProps) {
  const t = useTranslations('dashboard.catalog.editor.showcase');
  const tWindow = useTranslations('dashboard.catalog.collections.state');
  const format = useFormatter();
  const { control } = useFormContext<ProductFormValues>();
  const [status, media, published] = useWatch({ control, name: ['status', 'media', 'isPublished'] });
  const hasImage = media.some((item) => item.kind === 'image');
  const publishable = status === 'active' && hasImage;

  const upgrade = (
    <Link href={catalogRoutes.billing(orgSlug)} className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline">
      <Lock aria-hidden="true" className="size-3" />
      {t('upgrade')}
    </Link>
  );

  return (
    <Section variant="card" title={t('title')} description={t('description')}>
      <FormField
        control={control}
        name="isPublished"
        render={({ field }) => (
          <Switch
            checked={field.value}
            onCheckedChange={field.onChange}
            disabled={!canPublish || (!field.value && !publishable)}
            label={t('publish')}
            description={
              !canPublish ? t('noPermission') : publishable || field.value ? t('publishHint') : t('publishNeeds')
            }
          />
        )}
      />
      <FormField
        control={control}
        name="isFeatured"
        render={({ field }) => (
          <div className="flex flex-col gap-1">
            <Switch
              checked={published && field.value}
              onCheckedChange={field.onChange}
              disabled={!canPublish || !showcase || !published}
              label={t('featured')}
              description={t('featuredHint')}
            />
            {showcase ? null : upgrade}
          </div>
        )}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('collections')}</legend>
        {!showcase ? (
          upgrade
        ) : collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('noCollections')}{' '}
            <Link href={catalogRoutes.collections(orgSlug)} className="font-medium text-primary underline-offset-2 hover:underline">
              {t('createCollection')}
            </Link>
          </p>
        ) : (
          <FormField
            control={control}
            name="collectionIds"
            render={({ field }) => (
              <ul className="flex flex-col gap-1">
                {collections.map((collection) => {
                  const state = windowState(collection, now);
                  const checked = field.value.includes(collection.id);
                  return (
                    <li key={collection.id} className="flex items-center justify-between gap-2">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(next) =>
                          field.onChange(
                            next === true
                              ? [...field.value, collection.id]
                              : field.value.filter((id) => id !== collection.id),
                          )
                        }
                        label={collection.name}
                        description={
                          state === 'scheduled' && collection.visibleFrom
                            ? t('startsOn', { date: format.dateTime(new Date(collection.visibleFrom), { dateStyle: 'medium', timeZone }) })
                            : state === 'live' && collection.visibleUntil
                              ? t('endsOn', { date: format.dateTime(new Date(Date.parse(collection.visibleUntil) - 1), { dateStyle: 'medium', timeZone }) })
                              : undefined
                        }
                      />
                      <Badge variant={STATE_BADGE[state]} size="sm">
                        {tWindow(state)}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          />
        )}
      </fieldset>
    </Section>
  );
}
