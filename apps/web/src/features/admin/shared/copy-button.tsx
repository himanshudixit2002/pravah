'use client';

import { IconButton } from '@pravah/ui-web/components/icon-button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

/** Copies a value (an id, a payload) to the clipboard and confirms with a short toast. */
export function CopyButton({
  value,
  label,
  copiedMessage,
}: {
  readonly value: string;
  /** Accessible name; defaults to "Copy ID". */
  readonly label?: string;
  readonly copiedMessage?: string;
}) {
  const t = useTranslations('admin.common');
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(copiedMessage ?? t('copied'));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t('copyFailed'));
    }
  };
  return (
    <IconButton variant="ghost" size="sm" label={label ?? t('copyId')} onClick={() => void copy()}>
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </IconButton>
  );
}
