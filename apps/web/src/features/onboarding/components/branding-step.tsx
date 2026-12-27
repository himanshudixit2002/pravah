'use client';

import { MEGABYTE } from '@pravah/files';
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { CircleCheck } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FileUpload } from '@/components/file-upload/file-upload';
import { cn } from '@/lib/cn';
import { BRAND_SWATCHES, isHexColor, readableTextOn } from '../lib/color';
import { type WizardOrganization } from '../lib/view';
import { BrandingStepSchema, type BrandingStepOutput } from '../schemas';
import { OnboardingFormMessage } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

const FIELDS = ['logoFileId', 'brandColor'] as const;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export interface BrandingStepProps {
  readonly organization: WizardOrganization;
  readonly onSave: StepSave<BrandingStepOutput>;
  readonly onBack: () => void;
  readonly onSkip: () => void;
}

/** Logo upload (the files module's flow) and a brand colour with a live preview. */
export function BrandingStep({ organization, onSave, onBack, onSkip }: BrandingStepProps) {
  const t = useTranslations('onboarding.branding');
  const form = useZodForm({
    schema: BrandingStepSchema,
    defaultValues: {
      logoFileId: organization.logoFileId,
      brandColor: organization.brandColor ?? '',
    },
  });
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, onSave);
  const [uploaded, setUploaded] = useState(false);
  const color = form.watch('brandColor');
  const previewColor = isHexColor(color) ? color : BRAND_SWATCHES[0];

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <div className="grid gap-3">
        <span className="text-sm font-medium">{t('logo')}</span>
        {organization.logoUrl && !uploaded ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Image
              src={organization.logoUrl}
              alt={t('currentLogo')}
              width={64}
              height={64}
              className="size-16 rounded-lg border border-border object-cover"
            />
            {t('currentLogo')}
          </div>
        ) : null}
        <FileUpload
          purpose="logo"
          orgSlug={organization.slug}
          accept={LOGO_TYPES}
          maxSizeBytes={10 * MEGABYTE}
          onUploaded={(file) => {
            form.setValue('logoFileId', file.id, { shouldDirty: true });
            setUploaded(true);
          }}
        />
        {uploaded ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-success">
            <CircleCheck aria-hidden="true" className="size-4" /> {t('logoReady')}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t('logoHint')}</p>
        )}
      </div>

      <FormField
        control={form.control}
        name="brandColor"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('brandColor')}</FormLabel>
            <div role="group" aria-label={t('swatches')} className="flex flex-wrap gap-2">
              {BRAND_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={swatch}
                  aria-pressed={field.value.toUpperCase() === swatch}
                  onClick={() => field.onChange(swatch)}
                  style={{ backgroundColor: swatch }}
                  className={cn(
                    'size-9 rounded-full border-2 border-background shadow-xs ring-offset-2 ring-offset-background outline-none pointer-coarse:size-11',
                    'focus-visible:ring-2 focus-visible:ring-ring',
                    field.value.toUpperCase() === swatch && 'ring-2 ring-foreground',
                  )}
                />
              ))}
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="color"
                  value={previewColor}
                  onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                  className="size-9 cursor-pointer rounded-md border border-border bg-transparent"
                  aria-label={t('custom')}
                />
              </label>
              <Input
                aria-label={t('hex')}
                value={field.value}
                onChange={(event) => field.onChange(event.target.value.trim().toUpperCase())}
                onBlur={field.onBlur}
                placeholder="#2A9684"
                maxLength={7}
                className="w-32 font-mono uppercase"
              />
            </div>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />

      <div className="grid gap-2">
        <span className="text-sm font-medium">{t('preview')}</span>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <span className="truncate font-display font-semibold">{organization.displayName}</span>
          <span
            className="rounded-md px-3 py-1.5 text-sm font-medium"
            style={{ backgroundColor: previewColor, color: readableTextOn(previewColor) }}
          >
            {t('previewButton')}
          </span>
        </div>
      </div>

      <StepActions onBack={onBack} onSkip={onSkip} pending={pending} />
    </Form>
  );
}
