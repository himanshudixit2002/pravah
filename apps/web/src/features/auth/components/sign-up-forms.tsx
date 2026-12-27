'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Form, FormRootMessage, useZodForm } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import { type AuthProviders } from '../lib/auth-providers';
import { type AuthMethod } from '../lib/methods';
import { MagicLinkSignUpSchema, PasswordSignUpSchema, PhoneOtpSignUpSchema } from '../schemas';
import { sendSignUpCode, sendSignUpLink, signUpWithPassword } from '../server/actions';
import { ConsentFields, DisplayNameField, EmailField, PasswordField, PhoneField } from './fields';
import { GoogleButton } from './google-button';
import { MethodTabs } from './method-tabs';
import { useActionForm } from './use-action-form';

const PASSWORD_FIELDS = ['displayName', 'email', 'password', 'acceptTerms'] as const;
const EMAIL_FIELDS = ['email', 'acceptTerms'] as const;
const PHONE_FIELDS = ['phone', 'acceptTerms'] as const;

interface SignUpFormProps {
  readonly next: string | null;
}

export function PasswordSignUpForm({ next }: SignUpFormProps) {
  const t = useTranslations('auth');
  const form = useZodForm({
    schema: PasswordSignUpSchema,
    defaultValues: {
      displayName: '',
      email: '',
      password: '',
      marketingConsent: false,
      acceptTerms: false,
      next,
    },
  });
  const { pending, submit } = useActionForm(form, PASSWORD_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => signUpWithPassword(values))}>
      <FormRootMessage />
      <DisplayNameField />
      <EmailField />
      <PasswordField
        label={t('fields.password')}
        autoComplete="new-password"
        hint={t('fields.passwordHint')}
      />
      <ConsentFields />
      <Button type="submit" fullWidth loading={pending}>
        {t('signUp.submit')}
      </Button>
    </Form>
  );
}

export function EmailLinkSignUpForm({ next }: SignUpFormProps) {
  const t = useTranslations('auth.magicLink');
  const form = useZodForm({
    schema: MagicLinkSignUpSchema,
    defaultValues: { email: '', marketingConsent: false, acceptTerms: false, next },
  });
  const { pending, submit } = useActionForm(form, EMAIL_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => sendSignUpLink(values))}>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <FormRootMessage />
      <EmailField />
      <ConsentFields />
      <Button type="submit" fullWidth loading={pending}>
        {t('submit')}
      </Button>
    </Form>
  );
}

export function PhoneCodeSignUpForm({
  next,
  available,
}: SignUpFormProps & { readonly available: boolean }) {
  const t = useTranslations('auth.phoneCode');
  const form = useZodForm({
    schema: PhoneOtpSignUpSchema,
    defaultValues: { phone: '', marketingConsent: false, acceptTerms: false, next },
  });
  const { pending, submit } = useActionForm(form, PHONE_FIELDS);
  return (
    <Form form={form} onSubmit={(values) => submit(() => sendSignUpCode(values))}>
      <p className="text-sm text-muted-foreground">
        {available ? t('description') : t('unavailable')}
      </p>
      <FormRootMessage />
      <PhoneField disabled={!available} />
      <ConsentFields />
      <Button type="submit" fullWidth loading={pending} disabled={!available}>
        {t('submit')}
      </Button>
    </Form>
  );
}

export interface SignUpPanelProps {
  readonly next: string | null;
  readonly providers: AuthProviders;
  readonly defaultMethod?: AuthMethod;
}

/** Creating an account with the same methods as signing in, plus consent and the terms. */
export function SignUpPanel({ next, providers, defaultMethod = 'password' }: SignUpPanelProps) {
  const t = useTranslations('auth.signUp');
  return (
    <MethodTabs
      defaultMethod={defaultMethod}
      panels={{
        password: <PasswordSignUpForm next={next} />,
        emailLink: <EmailLinkSignUpForm next={next} />,
        phone: <PhoneCodeSignUpForm next={next} available={providers.phone} />,
      }}
      alternative={
        <div className="grid gap-2">
          <GoogleButton next={next} purpose="sign-up" available={providers.google} />
          <p className="text-center text-xs text-muted-foreground">{t('googleTerms')}</p>
        </div>
      }
    />
  );
}
