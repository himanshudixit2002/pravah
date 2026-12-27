'use client';

import { CountdownTimer, type CountdownTimerProps } from '@pravah/ui-web/components/countdown-timer';
import { useTranslations } from 'next-intl';

/**
 * The design system's countdown with translated unit names and screen-reader summary (labels that
 * are functions cannot cross from Server Components, so this thin client wrapper builds them).
 */
export function Countdown({
  target,
  variant = 'compact',
  className,
  onExpire,
}: {
  readonly target: string;
  readonly variant?: CountdownTimerProps['variant'];
  readonly className?: string;
  readonly onExpire?: () => void;
}) {
  const t = useTranslations('public.common.countdown');
  return (
    <CountdownTimer
      target={target}
      variant={variant}
      className={className}
      onExpire={onExpire}
      labels={{
        days: t('days'),
        hours: t('hours'),
        minutes: t('minutes'),
        seconds: t('seconds'),
        expired: t('expired'),
        remaining: (parts) =>
          parts.expired
            ? t('expired')
            : t('remaining', { days: parts.days, hours: parts.hours, minutes: parts.minutes, seconds: parts.seconds }),
      }}
    />
  );
}
