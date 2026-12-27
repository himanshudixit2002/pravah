'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type ProfileDto } from '@pravah/identity-access';
import { Avatar, AvatarFallback, AvatarImage, initialsOf } from '@pravah/ui-web/components/avatar';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { ImageMinus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { FileUpload } from '@/components/file-upload/file-upload';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { KEYED_ISSUES, useCustomerErrorTranslator } from '../../shared/form-errors';
import {
  ProfileFormSchema,
  type ProfileFormOutput,
  type ProfileFormValues,
} from '../schemas';
import { updateAccountProfile } from '../server/actions';

const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const;
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const FIELDS = ['displayName', 'avatarFileId', 'marketingConsent'] as const;

function formValues(profile: ProfileDto): ProfileFormValues {
  return {
    displayName: profile.displayName,
    avatarFileId: profile.avatarFileId,
    marketingConsent: profile.marketingConsent,
  };
}

export interface ProfileFormProps {
  readonly profile: ProfileDto;
  /** The saved avatar's public URL. */
  readonly avatarUrl: string | null;
}

/**
 * Name, photo and marketing consent. The photo uploads through the files module first and is
 * attached on save; the form carries the profile version so a save from a stale tab is refused
 * (`CONFLICT`) instead of overwriting newer changes.
 */
export function ProfileForm({ profile, avatarUrl }: ProfileFormProps) {
  const t = useTranslations('customer.settings.profile');
  const tActions = useTranslations('common.actions');
  const translate = useCustomerErrorTranslator();
  const [version, setVersion] = useState(profile.version);
  const form = useForm<ProfileFormValues, unknown, ProfileFormOutput>({
    resolver: zodResolver(ProfileFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: formValues(profile),
  });
  const [avatarFileId, displayName] = useWatch({
    control: form.control,
    name: ['avatarFileId', 'displayName'],
  });
  const avatarChanged = avatarFileId !== profile.avatarFileId;
  const shownAvatar = avatarChanged ? null : avatarUrl;

  const onSubmit = async (values: ProfileFormOutput) => {
    const result = await updateAccountProfile({ ...values, expectedVersion: version });
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: [...FIELDS] });
      return;
    }
    setVersion(result.data.version);
    form.reset(formValues(result.data));
    toast.success(t('saved'));
  };

  return (
    <Form form={form} onSubmit={onSubmit} className="max-w-xl">
      <FormRootMessage />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          <Avatar size="xl" className="size-20">
            {shownAvatar ? <AvatarImage src={shownAvatar} alt="" /> : null}
            <AvatarFallback>{initialsOf(displayName || profile.displayName)}</AvatarFallback>
          </Avatar>
          {avatarChanged && avatarFileId ? (
            <Badge variant="info" size="sm">
              {t('photoReady')}
            </Badge>
          ) : null}
        </div>
        <div className="grid flex-1 gap-2">
          <span className="text-sm font-medium" id="avatar-label">
            {t('photo')}
          </span>
          <FileUpload
            purpose="avatar"
            accept={AVATAR_TYPES}
            maxSizeBytes={AVATAR_MAX_BYTES}
            onUploaded={(file) =>
              form.setValue('avatarFileId', file.id, { shouldDirty: true, shouldValidate: true })
            }
          />
          {avatarFileId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start"
              leadingIcon={<ImageMinus />}
              onClick={() => form.setValue('avatarFileId', null, { shouldDirty: true })}
            >
              {t('removePhoto')}
            </Button>
          ) : null}
        </div>
      </div>
      <FormField
        control={form.control}
        name="displayName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('name')}</FormLabel>
            <FormControl>
              <Input autoComplete="name" maxLength={80} {...field} />
            </FormControl>
            <FormDescription>{t('nameHint')}</FormDescription>
            <FormMessage t={translate} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="marketingConsent"
        render={({ field }) => (
          <FormItem>
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              label={t('marketing')}
              description={t('marketingHint')}
            />
          </FormItem>
        )}
      />
      <div className="flex justify-end">
        <Button
          type="submit"
          loading={form.formState.isSubmitting}
          disabled={!form.formState.isDirty}
        >
          {tActions('save')}
        </Button>
      </div>
    </Form>
  );
}
