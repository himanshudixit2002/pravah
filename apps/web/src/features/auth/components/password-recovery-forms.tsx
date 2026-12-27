'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { MailCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AUTH_ROUTES } from '../lib/destinations';
import { ForgotPasswordSchema, ResetPasswordSchema } from '../schemas';
import { requestPasswordReset, updatePassword } from '../server/actions';
import { AuthFormMessage } from './auth-form-message';
import { EmailField, PasswordField } from './fields';
import { PasswordInput } from './password-input';
import { useActionForm } from './use-action-form';

const FORGOT_FIELDS = ['email'] as const;
const RESET_FIELDS = ['password', 'confirmPassword'] as const;

/** Asks for the account e-mail, then says a link is on its way (whether or not it exists). */
export function ForgotPasswordForm() {
  const t = useTranslations('auth.forgotPassword');
  const form = useZodForm({ schema: ForgotPasswordSchema, defaultValues: { email: '' } });
  const { pending, submit } = useActionForm(form, FORGOT_FIELDS);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div role="status" className="grid justify-items-center gap-3 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-success/10 text-success">
          <MailCheck aria-hidden="true" className="size-6" />
        </span>
        <h2 className="font-display text-lg font-semibold">{t('sentTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('sentDescription', { email: sentTo })}</p>
        <Button asChild variant="outline" className="mt-2">
          <Link href={AUTH_ROUTES.signIn as Route}>{t('backToSignIn')}</Link>
        </Button>
      </div>
    );
  }
  return (
    <Form
      form={form}
      onSubmit={(values) =>
        submit(
          () => requestPasswordReset(values),
          () => setSentTo(values.email),
        )
      }
    >
      <FormRootMessage />
      <EmailField autoFocus />
      <Button type="submit" fullWidth loading={pending}>
        {t('submit')}
      </Button>
    </Form>
  );
}

/** The new password, twice; saving keeps the recovery session signed in. */
export function ResetPasswordForm() {
  const t = useTranslations('auth');
  const form = useZodForm({
    schema: ResetPasswordSchema,
    defaultValues: { password: '', confirmPassword: '' },
  });
  const { pending, submit } = useActionForm(form, RESET_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => updatePassword(values))}>
      <FormRootMessage />
      <PasswordField
        label={t('fields.newPassword')}
        autoComplete="new-password"
        hint={t('fields.passwordHint')}
      />
      <FormField
        control={form.control}
        name="confirmPassword"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('fields.confirmPassword')}</FormLabel>
            <FormControl>
              <PasswordInput autoComplete="new-password" {...field} />
            </FormControl>
            <AuthFormMessage />
          </FormItem>
        )}
      />
      <Button type="submit" fullWidth loading={pending}>
        {t('resetPassword.submit')}
      </Button>
    </Form>
  );
}
