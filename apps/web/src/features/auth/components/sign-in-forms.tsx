'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  Form,
  FormField,
  FormItem,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AUTH_ROUTES } from '../lib/destinations';
import { MagicLinkSignInSchema, PasswordSignInSchema, PhoneOtpSignInSchema } from '../schemas';
import { sendSignInCode, sendSignInLink, signInWithPassword } from '../server/actions';
import { EmailField, PasswordField, PhoneField } from './fields';
import { useActionForm } from './use-action-form';

const PASSWORD_FIELDS = ['email', 'password'] as const;
const EMAIL_FIELDS = ['email'] as const;
const PHONE_FIELDS = ['phone'] as const;

export interface SignInFormProps {
  /** Where to continue afterwards (already checked with `safeNext`). */
  readonly next: string | null;
}

export function PasswordSignInForm({ next }: SignInFormProps) {
  const t = useTranslations('auth');
  const form = useZodForm({
    schema: PasswordSignInSchema,
    defaultValues: { email: '', password: '', rememberDevice: true, next },
  });
  const { pending, submit } = useActionForm(form, PASSWORD_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => signInWithPassword(values))}>
      <FormRootMessage />
      <EmailField />
      <PasswordField
        label={t('fields.password')}
        autoComplete="current-password"
        labelAction={
          <Link
            href={AUTH_ROUTES.forgotPassword as Route}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('signIn.forgotPassword')}
          </Link>
        }
      />
      <FormField
        control={form.control}
        name="rememberDevice"
        render={({ field }) => (
          <FormItem className="gap-0">
            <Checkbox
              label={t('signIn.rememberDevice')}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              name={field.name}
            />
          </FormItem>
        )}
      />
      <Button type="submit" fullWidth loading={pending}>
        {t('signIn.submit')}
      </Button>
    </Form>
  );
}

export function EmailLinkSignInForm({ next }: SignInFormProps) {
  const t = useTranslations('auth.magicLink');
  const form = useZodForm({ schema: MagicLinkSignInSchema, defaultValues: { email: '', next } });
  const { pending, submit } = useActionForm(form, EMAIL_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => sendSignInLink(values))}>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <FormRootMessage />
      <EmailField />
      <Button type="submit" fullWidth loading={pending}>
        {t('submit')}
      </Button>
    </Form>
  );
}

export function PhoneCodeSignInForm({
  next,
  available,
}: SignInFormProps & { readonly available: boolean }) {
  const t = useTranslations('auth.phoneCode');
  const form = useZodForm({ schema: PhoneOtpSignInSchema, defaultValues: { phone: '', next } });
  const { pending, submit } = useActionForm(form, PHONE_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => sendSignInCode(values))}>
      <p className="text-sm text-muted-foreground">
        {available ? t('description') : t('unavailable')}
      </p>
      <FormRootMessage />
      <PhoneField disabled={!available} />
      <Button type="submit" fullWidth loading={pending} disabled={!available}>
        {t('submit')}
      </Button>
    </Form>
  );
}
