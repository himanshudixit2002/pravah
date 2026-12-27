'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { LOCALES, isAppLocale } from '@/i18n/config';
import { setLocale } from '@/server/actions/preferences';
import { showErrorToast } from '@/lib/toast-on-demand';

/** English / हिन्दी. Each language is labelled in its own script, as users expect. */
export function LocaleSwitcher({ className }: { readonly className?: string }) {
  const t = useTranslations('common.locale');
  const locale = useLocale();
  const [pending, startTransition] = useTransition();

  const choose = (next: string) => {
    if (!isAppLocale(next) || next === locale) return;
    startTransition(async () => {
      const result = await setLocale({ locale: next });
      if (!result.ok) void showErrorToast(result.error.message);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={className}
          aria-label={t('label')}
          loading={pending}
        >
          <Languages aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={locale} onValueChange={choose}>
          {LOCALES.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} lang={option}>
              {t(`names.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
