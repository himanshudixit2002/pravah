'use client';

import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { archiveProductAction, restoreProductAction } from '../server/product-actions';

export interface ProductActionsMenuProps {
  readonly orgSlug: string;
  readonly productId: string;
  readonly version: number;
  readonly archived: boolean;
}

/** Archive (with a confirmation) or restore a product from its page header. */
export function ProductActionsMenu({ orgSlug, productId, version, archived }: ProductActionsMenuProps) {
  const t = useTranslations('dashboard.catalog.product');
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const restore = () =>
    startTransition(async () => {
      const result = await restoreProductAction({ orgSlug, productId, expectedVersion: version });
      if (result.ok) toast.success(t('restored'));
      else toast.error(result.error.message);
    });

  const archive = async () => {
    const result = await archiveProductAction({ orgSlug, productId, expectedVersion: version });
    if (result.ok) {
      toast.success(t('archived'));
      setConfirm(false);
    } else {
      toast.error(result.error.message);
    }
  };

  if (archived) {
    return (
      <Button type="button" variant="outline" leadingIcon={<ArchiveRestore />} loading={pending} onClick={restore}>
        {t('restore')}
      </Button>
    );
  }
  return (
    <>
      <Button type="button" variant="outline" leadingIcon={<Archive />} onClick={() => setConfirm(true)}>
        {t('archive')}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('archiveTitle')}
        description={t('archiveDescription')}
        confirmLabel={t('archive')}
        destructive
        onConfirm={archive}
      />
    </>
  );
}
