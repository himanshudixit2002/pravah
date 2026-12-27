'use client';

import { ThemeToggle } from '@pravah/ui-web/components/theme';
import { useTranslations } from 'next-intl';

/** ui-web's light/dark/system menu with translated labels. */
export function ThemeMenu({ className }: { readonly className?: string }) {
  const t = useTranslations('common.theme');
  return (
    <ThemeToggle
      className={className}
      labels={{ toggle: t('toggle'), light: t('light'), dark: t('dark'), system: t('system') }}
    />
  );
}
