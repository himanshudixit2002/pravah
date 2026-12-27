'use client';

import { Separator } from '@pravah/ui-web/components/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { KeyRound, Mail, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { AUTH_METHODS, isAuthMethod, type AuthMethod } from '../lib/methods';

const ICONS: Record<AuthMethod, ReactNode> = {
  password: <KeyRound aria-hidden="true" className="hidden sm:block" />,
  emailLink: <Mail aria-hidden="true" className="hidden sm:block" />,
  phone: <Smartphone aria-hidden="true" className="hidden sm:block" />,
};

export interface MethodTabsProps {
  readonly defaultMethod: AuthMethod;
  readonly panels: Readonly<Record<AuthMethod, ReactNode>>;
  /** Rendered under the tabs, after an "or" divider (the Google button). */
  readonly alternative: ReactNode;
}

/** Password, e-mail link and phone code as tabs, then the Google alternative. */
export function MethodTabs({ defaultMethod, panels, alternative }: MethodTabsProps) {
  const t = useTranslations('auth');
  const [method, setMethod] = useState<AuthMethod>(defaultMethod);
  return (
    <div className="grid grid-cols-1 gap-6">
      <Tabs value={method} onValueChange={(value) => isAuthMethod(value) && setMethod(value)}>
        <TabsList fullWidth aria-label={t('methods.label')}>
          {AUTH_METHODS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {ICONS[key]}
              <span className="truncate">{t(`methods.${key}`)}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {AUTH_METHODS.map((key) => (
          <TabsContent key={key} value={key}>
            {panels[key]}
          </TabsContent>
        ))}
      </Tabs>
      <div className="flex items-center gap-3" role="presentation">
        <Separator className="flex-1" />
        <span className="text-xs tracking-wide text-muted-foreground uppercase">
          {t('divider')}
        </span>
        <Separator className="flex-1" />
      </div>
      {alternative}
    </div>
  );
}
