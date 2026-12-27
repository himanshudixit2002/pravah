'use client';

import { Button, type ButtonProps } from '@pravah/ui-web/components/button';
import { Share2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { notify } from './notify';

export interface SharePayload {
  readonly title: string;
  readonly text: string;
  /** Root-relative path; resolved against the current origin when shared. */
  readonly path: string;
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Share a page: the system share sheet where the browser has one (Web Share API, phones), else the
 * link goes to the clipboard with a confirmation toast.
 */
export function ShareButton({
  payload,
  variant = 'outline',
  size = 'md',
  className,
}: {
  readonly payload: SharePayload;
  readonly variant?: ButtonProps['variant'];
  readonly size?: ButtonProps['size'];
  readonly className?: string;
}) {
  const t = useTranslations('public.common.share');
  const share = async () => {
    const url = new URL(payload.path, window.location.origin).toString();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: payload.title, text: payload.text, url });
        return;
      } catch (error) {
        if (isAbort(error)) return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      await notify.success(t('copied'));
    } catch {
      await notify.error(t('failed'));
    }
  };
  return (
    <Button type="button" variant={variant} size={size} leadingIcon={<Share2 />} onClick={() => void share()} className={className}>
      {t('button')}
    </Button>
  );
}
