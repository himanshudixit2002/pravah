'use client';

import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { customerRoutes } from '@/features/sales/common/routes';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import { deleteCustomerAction } from '../../server/actions';

/**
 * Removes a customer from the CRM (a soft delete: invoices and orders keep their snapshot and the
 * phone and email become free for a new record).
 */
export function DeleteCustomerButton({
  orgSlug,
  customerId,
  version,
  name,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly version: number;
  readonly name: string;
}) {
  const t = useTranslations('dashboard.customers.profile');
  const messageFor = useActionErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const confirm = async () => {
    const result = await deleteCustomerAction({ orgSlug, customerId, version });
    if (!result.ok) {
      toast.error(messageFor(result.error));
      return;
    }
    toast.success(t('deleted', { name }));
    setOpen(false);
    router.replace(customerRoutes.customers(orgSlug));
  };
  return (
    <>
      <Button variant="ghost" leadingIcon={<Trash2 />} onClick={() => setOpen(true)}>
        {t('delete')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('deleteTitle', { name })}
        description={t('deleteDescription')}
        confirmLabel={t('delete')}
        destructive
        onConfirm={confirm}
      />
    </>
  );
}
