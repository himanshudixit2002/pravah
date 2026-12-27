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
import { Spinner } from '@pravah/ui-web/components/spinner';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { SLUG_STATUS_MESSAGE, suggestSlug } from '../lib/slug';
import { ProfileStepSchema, type ProfileStepOutput, type ProfileStepValues } from '../schemas';
import { checkSlugAvailability } from '../server/actions';
import {
  OnboardingFormMessage,
  useOnboardingValidationTranslator,
} from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useSlugAvailability, type SlugCheckState } from './use-slug-availability';
import { useStepSubmit, type StepSave } from './use-step-form';

const FIELDS = ['displayName', 'legalName', 'slug'] as const;

export interface ProfileStepProps {
  readonly value: ProfileStepValues;
  readonly onSave: StepSave<ProfileStepOutput>;
  readonly onBack?: () => void;
  /** After creation the page address is fixed: shown, not editable. */
  readonly slugLocked: boolean;
  /** `localhost:3000/b/`: how the public page address starts. */
  readonly storefrontPrefix: string;
  readonly submitLabel?: string;
}

function SlugStatusLine({ status }: { readonly status: SlugCheckState }) {
  const t = useTranslations('onboarding.profile');
  const translate = useOnboardingValidationTranslator();
  if (status === 'checking') {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Spinner className="size-3.5" /> {t('slugChecking')}
      </p>
    );
  }
  if (status === 'available') {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-success">
        <CircleCheck aria-hidden="true" className="size-3.5" /> {t('slugAvailable')}
      </p>
    );
  }
  if (status === 'idle') return null;
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {translate(SLUG_STATUS_MESSAGE[status])}
    </p>
  );
}

/**
 * Business name, optional legal name and the page address (suggested from the name until edited),
 * checked live while typing. Creating the business re-checks the address on the server.
 */
export function ProfileStep({
  value,
  onSave,
  onBack,
  slugLocked,
  storefrontPrefix,
  submitLabel,
}: ProfileStepProps) {
  const t = useTranslations('onboarding.profile');
  const form = useZodForm({ schema: ProfileStepSchema, defaultValues: value });
  const [slugEdited, setSlugEdited] = useState(value.slug !== '');
  const slug = form.watch('slug');

  const check = useCallback(async (candidate: string) => {
    const result = await checkSlugAvailability({ slug: candidate });
    return result.ok ? result.data.status : null;
  }, []);
  const status = useSlugAvailability(slugLocked ? '' : slug, check);

  const save = useCallback<StepSave<ProfileStepOutput>>(
    (values) => {
      // `idle` means the live check could not answer: the server re-checks the slug anyway.
      if (slugLocked || status === 'available' || status === 'idle') return onSave(values);
      if (status !== 'checking') {
        form.setError('slug', { type: 'custom', message: SLUG_STATUS_MESSAGE[status] });
      }
    },
    [form, onSave, slugLocked, status],
  );
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, save);

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="displayName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('displayName')}</FormLabel>
            <FormControl>
              <Input
                autoComplete="organization"
                placeholder={t('displayNamePlaceholder')}
                {...field}
                onChange={(event) => {
                  field.onChange(event);
                  if (!slugEdited && !slugLocked) {
                    form.setValue('slug', suggestSlug(event.target.value));
                  }
                }}
              />
            </FormControl>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="legalName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('legalName')}</FormLabel>
            <FormControl>
              <Input {...field} />
            </FormControl>
            <FormDescription>{t('legalNameHint')}</FormDescription>
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="slug"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('slug')}</FormLabel>
            <div className="flex items-stretch overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring dark:bg-card">
              <span className="flex items-center border-r border-input bg-muted px-3 text-sm text-muted-foreground">
                {storefrontPrefix}
              </span>
              <FormControl>
                <input
                  {...field}
                  readOnly={slugLocked}
                  autoCapitalize="none"
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none read-only:text-muted-foreground"
                  onChange={(event) => {
                    setSlugEdited(true);
                    field.onChange(event.target.value.toLowerCase());
                  }}
                />
              </FormControl>
            </div>
            {slugLocked ? (
              <FormDescription>{t('slugLocked')}</FormDescription>
            ) : (
              <>
                <FormDescription>{t('slugHint')}</FormDescription>
                <SlugStatusLine status={status} />
              </>
            )}
            <OnboardingFormMessage />
          </FormItem>
        )}
      />
      <StepActions onBack={onBack} pending={pending} submitLabel={submitLabel ?? t('create')} />
    </Form>
  );
}
