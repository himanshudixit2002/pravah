'use client';

import { type AuthProviders } from '../lib/auth-providers';
import { GoogleButton } from './google-button';
import { type AuthMethod } from '../lib/methods';
import { MethodTabs } from './method-tabs';
import { EmailLinkSignInForm, PasswordSignInForm, PhoneCodeSignInForm } from './sign-in-forms';

export interface SignInPanelProps {
  readonly next: string | null;
  readonly providers: AuthProviders;
  readonly defaultMethod?: AuthMethod;
}

/** Every sign-in method on one card: password, e-mail link, phone code and Google. */
export function SignInPanel({ next, providers, defaultMethod = 'password' }: SignInPanelProps) {
  return (
    <MethodTabs
      defaultMethod={defaultMethod}
      panels={{
        password: <PasswordSignInForm next={next} />,
        emailLink: <EmailLinkSignInForm next={next} />,
        phone: <PhoneCodeSignInForm next={next} available={providers.phone} />,
      }}
      alternative={<GoogleButton next={next} purpose="sign-in" available={providers.google} />}
    />
  );
}
