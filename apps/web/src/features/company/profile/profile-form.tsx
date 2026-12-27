'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { OrganizationDto } from '@pravah/organizations';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { PhoneInput } from '@pravah/ui-web/components/phone-input';
import type { SelectOption } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { SectionFormCard } from '@/features/settings/components/section-form-card';
import {
  BUSINESS_TYPES,
  MAX_CATEGORIES,
  categoriesForType,
  categoriesOf,
  isBusinessType,
} from '@/features/onboarding/lib/taxonomy';
import { applyActionError, stripPrefixes } from '../shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '../shared/form-errors';
import { SelectField, TextareaField, TextField } from '../shared/form-fields';
import { updateProfile } from './actions';

export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'youtube', 'x', 'linkedin'] as const;

const optionalUrl = z
  .string()
  .trim()
  .refine((value) => value === '' || z.url({ protocol: /^https?$/ }).safeParse(value).success, {
    message: 'URL_INVALID',
  });

const ProfileFormSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(1).max(200),
  businessType: z.string().min(2).max(40),
  categoryKeys: z.array(z.string()).max(MAX_CATEGORIES),
  story: z.string().trim().max(2000),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  email: z
    .string()
    .trim()
    .refine((value) => value === '' || z.email().safeParse(value).success, { message: 'EMAIL_INVALID' }),
  website: optionalUrl,
  social: z.object(
    Object.fromEntries(SOCIAL_PLATFORMS.map((platform) => [platform, optionalUrl])) as Record<
      (typeof SOCIAL_PLATFORMS)[number],
      typeof optionalUrl
    >,
  ),
});
type ProfileFormValues = z.infer<typeof ProfileFormSchema>;

function toValues(organization: OrganizationDto): ProfileFormValues {
  const links = organization.contact.socialLinks;
  return {
    displayName: organization.displayName,
    legalName: organization.legalName,
    businessType: organization.businessType,
    categoryKeys: [...organization.categoryKeys],
    story: organization.story ?? '',
    phone: organization.contact.phone,
    whatsapp: organization.contact.whatsapp,
    email: organization.contact.email ?? '',
    website: organization.contact.website ?? '',
    social: Object.fromEntries(
      SOCIAL_PLATFORMS.map((platform) => [platform, links[platform] ?? '']),
    ) as ProfileFormValues['social'],
  };
}

/** Names, business type and categories, story and every way customers reach the business. */
export function ProfileForm({
  orgSlug,
  organization,
}: {
  readonly orgSlug: string;
  readonly organization: OrganizationDto;
}) {
  const t = useTranslations('dashboard.company.profile');
  const tBusiness = useTranslations('onboarding.business');
  const tCommon = useTranslations('dashboard.company.common');
  const te = useFormErrorTranslator();
  const form = useForm({
    resolver: zodResolver(ProfileFormSchema, KEYED_ERRORS),
    defaultValues: toValues(organization),
    mode: 'onTouched',
  });
  const businessType = useWatch({ control: form.control, name: 'businessType' });
  const typeOptions: SelectOption[] = BUSINESS_TYPES.map((type) => ({
    value: type,
    label: tBusiness(`types.${type}`),
  }));
  if (!isBusinessType(organization.businessType)) {
    typeOptions.push({ value: organization.businessType, label: organization.businessType });
  }

  const submit = async (values: ProfileFormValues) => {
    const socialLinks = Object.fromEntries(
      Object.entries(values.social).filter(([, url]) => url !== ''),
    );
    const result = await updateProfile({
      orgSlug,
      input: {
        expectedVersion: organization.version,
        displayName: values.displayName,
        legalName: values.legalName,
        businessType: values.businessType,
        categoryKeys: values.categoryKeys,
        story: values.story === '' ? null : values.story,
        contact: {
          phone: values.phone,
          whatsapp: values.whatsapp,
          email: values.email === '' ? null : values.email,
          website: values.website === '' ? null : values.website,
          socialLinks,
        },
      },
    });
    if (result.ok) {
      form.reset(toValues(result.data));
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: (path) => {
        const field = stripPrefixes('input.contact.socialLinks.', 'input.contact.', 'input.')(path);
        if (field === null) return null;
        return path.includes('socialLinks.') ? `social.${field}` : field;
      },
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <SectionFormCard title={t('title')} description={t('description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <TextField<ProfileFormValues> control={form.control} name="displayName" label={t('displayName')} description={t('displayNameHint')} />
          <TextField<ProfileFormValues> control={form.control} name="legalName" label={t('legalName')} description={t('legalNameHint')} />
          <SelectField<ProfileFormValues>
            control={form.control}
            name="businessType"
            label={tBusiness('typeLabel')}
            options={typeOptions}
          />
          <FormField
            control={form.control}
            name="categoryKeys"
            render={({ field }) => {
              const choices = isBusinessType(businessType) ? categoriesOf(businessType) : [];
              const selected = isBusinessType(businessType)
                ? categoriesForType(businessType, field.value)
                : field.value;
              return (
                <FormItem>
                  <FormLabel>{tBusiness('categoriesLabel')}</FormLabel>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label={tBusiness('categoriesLabel')}>
                    {choices.map((key) => (
                      <Checkbox
                        key={key}
                        label={tBusiness(`categories.${key}`)}
                        checked={selected.includes(key)}
                        disabled={!selected.includes(key) && selected.length >= MAX_CATEGORIES}
                        onCheckedChange={(checked) =>
                          field.onChange(
                            checked ? [...selected, key] : selected.filter((item) => item !== key),
                          )
                        }
                      />
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{tBusiness('categoriesHint')}</p>
                  <FormMessage t={te} />
                </FormItem>
              );
            }}
          />
        </div>
        <TextareaField<ProfileFormValues>
          control={form.control}
          name="story"
          label={t('story')}
          description={t('storyHint')}
          rows={5}
          maxLength={2000}
        />
        <fieldset className="grid gap-4">
          <legend className="mb-1 text-sm font-semibold">{t('contact')}</legend>
          <div className="grid gap-4 md:grid-cols-2">
            {(['phone', 'whatsapp'] as const).map((key) => (
              <FormField
                key={key}
                control={form.control}
                name={key}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t(key)}</FormLabel>
                    <FormControl>
                      <PhoneInput
                        value={field.value}
                        onValueChange={(e164) => field.onChange(e164)}
                        defaultCountry="IN"
                        countryLabel={t('countryCode')}
                      />
                    </FormControl>
                    <FormMessage t={te} />
                  </FormItem>
                )}
              />
            ))}
            <TextField<ProfileFormValues> control={form.control} name="email" label={t('email')} type="email" />
            <TextField<ProfileFormValues> control={form.control} name="website" label={t('website')} type="url" placeholder="https://" />
          </div>
        </fieldset>
        <fieldset className="grid gap-4">
          <legend className="mb-1 text-sm font-semibold">{t('social')}</legend>
          <div className="grid gap-4 md:grid-cols-2">
            {SOCIAL_PLATFORMS.map((platform) => (
              <TextField<ProfileFormValues>
                key={platform}
                control={form.control}
                name={`social.${platform}`}
                label={t(`platforms.${platform}`)}
                type="url"
                placeholder="https://"
              />
            ))}
          </div>
        </fieldset>
      </SectionFormCard>
    </Form>
  );
}
