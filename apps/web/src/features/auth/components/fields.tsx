'use client';

import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  useFormContext,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { PhoneInput } from '@pravah/ui-web/components/phone-input';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { AuthFormMessage } from './auth-form-message';
import { PasswordInput } from './password-input';

/**
 * Fields shared by the sign-in and sign-up forms. Each reads the surrounding `Form` context, so a
 * form only lists the fields it has; names match the auth schemas.
 */

interface EmailValues {
  email: string;
}

export function EmailField({ autoFocus }: { readonly autoFocus?: boolean }) {
  const t = useTranslations('auth.fields');
  const { control } = useFormContext<EmailValues>();
  return (
    <FormField
      control={control}
      name="email"
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t('email')}</FormLabel>
          <FormControl>
            <Input
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus={autoFocus}
              {...field}
            />
          </FormControl>
          <AuthFormMessage />
        </FormItem>
      )}
    />
  );
}

interface PhoneValues {
  phone: string;
}

export function PhoneField({ disabled }: { readonly disabled?: boolean }) {
  const t = useTranslations('auth.fields');
  const { control } = useFormContext<PhoneValues>();
  return (
    <FormField
      control={control}
      name="phone"
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel>{t('phone')}</FormLabel>
          <FormControl>
            <PhoneInput
              ref={field.ref}
              name={field.name}
              value={field.value || null}
              onValueChange={(e164) => field.onChange(e164 ?? '')}
              onBlur={field.onBlur}
              countryLabel={t('countryCode')}
              invalid={fieldState.invalid}
              disabled={disabled}
            />
          </FormControl>
          <AuthFormMessage />
        </FormItem>
      )}
    />
  );
}

interface PasswordValues {
  password: string;
}

export function PasswordField({
  label,
  autoComplete,
  hint,
  labelAction,
}: {
  readonly label: string;
  readonly autoComplete: 'current-password' | 'new-password';
  readonly hint?: string;
  /** Shown at the end of the label row ("Forgot password?"). */
  readonly labelAction?: ReactNode;
}) {
  const { control } = useFormContext<PasswordValues>();
  return (
    <FormField
      control={control}
      name="password"
      render={({ field }) => (
        <FormItem>
          <div className="flex items-center justify-between gap-2">
            <FormLabel>{label}</FormLabel>
            {labelAction}
          </div>
          <FormControl>
            <PasswordInput autoComplete={autoComplete} {...field} />
          </FormControl>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
          <AuthFormMessage />
        </FormItem>
      )}
    />
  );
}

interface DisplayNameValues {
  displayName: string;
}

export function DisplayNameField() {
  const t = useTranslations('auth.fields');
  const { control } = useFormContext<DisplayNameValues>();
  return (
    <FormField
      control={control}
      name="displayName"
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t('displayName')}</FormLabel>
          <FormControl>
            <Input autoComplete="name" placeholder={t('displayNamePlaceholder')} {...field} />
          </FormControl>
          <AuthFormMessage />
        </FormItem>
      )}
    />
  );
}

interface ConsentValues {
  marketingConsent: boolean;
  acceptTerms: boolean;
}

/** Marketing consent (optional, off by default) and the terms (required to continue). */
export function ConsentFields() {
  const t = useTranslations('auth.signUp');
  const { control } = useFormContext<ConsentValues>();
  return (
    <div className="grid gap-1">
      <FormField
        control={control}
        name="acceptTerms"
        render={({ field, fieldState }) => (
          <FormItem className="gap-0">
            <Checkbox
              label={t('acceptTerms')}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
              invalid={fieldState.invalid}
              name={field.name}
            />
            <AuthFormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="marketingConsent"
        render={({ field }) => (
          <FormItem className="gap-0">
            <Checkbox
              label={t('marketingConsent')}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
              name={field.name}
            />
          </FormItem>
        )}
      />
    </div>
  );
}
