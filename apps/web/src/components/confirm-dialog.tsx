'use client';

import { ConfirmDialog as BaseConfirmDialog } from '@pravah/ui-web/components/alert-dialog';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Defaults to "Are you sure?". */
  readonly title?: ReactNode;
  /** Defaults to "This cannot be undone." */
  readonly description?: ReactNode;
  readonly confirmLabel?: string;
  readonly destructive?: boolean;
  /** Awaited: the confirm button stays busy until it settles (e.g. a Server Action). */
  readonly onConfirm: () => void | Promise<void>;
}

/** ui-web's confirmation dialog with translated defaults, for irreversible actions. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive,
  onConfirm,
}: ConfirmDialogProps) {
  const t = useTranslations('common.confirm');
  return (
    <BaseConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title ?? t('title')}
      description={description ?? t('description')}
      confirmLabel={confirmLabel ?? t('confirm')}
      cancelLabel={t('cancel')}
      destructive={destructive}
      onConfirm={onConfirm}
    />
  );
}
