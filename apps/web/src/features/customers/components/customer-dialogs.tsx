'use client';

import { type CustomerDto } from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Pencil, UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { customerRoutes } from '@/features/sales/common/routes';
import { CustomerForm, type CustomerFormMode } from './customer-form';

export interface CustomerFormDialogProps {
  readonly orgSlug: string;
  readonly mode: CustomerFormMode;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: (customer: CustomerDto, created: boolean) => void;
  readonly compact?: boolean | undefined;
}

/** The customer form in a dialog (list page, 360 view, invoice editor and POS inline create). */
export function CustomerFormDialog({
  orgSlug,
  mode,
  open,
  onOpenChange,
  onSaved,
  compact,
}: CustomerFormDialogProps) {
  const t = useTranslations('dashboard.customers.form');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{mode.kind === 'edit' ? t('editTitle') : t('createTitle')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {open ? (
          <CustomerForm
            orgSlug={orgSlug}
            mode={mode}
            compact={compact}
            onCancel={() => onOpenChange(false)}
            onSaved={(customer, created) => {
              onOpenChange(false);
              onSaved(customer, created);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** "New customer": creates one and opens their 360 view. */
export function NewCustomerButton({ orgSlug }: { readonly orgSlug: string }) {
  const t = useTranslations('dashboard.customers.list');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button leadingIcon={<UserPlus />} onClick={() => setOpen(true)}>
        {t('new')}
      </Button>
      <CustomerFormDialog
        orgSlug={orgSlug}
        mode={{ kind: 'create' }}
        open={open}
        onOpenChange={setOpen}
        onSaved={(customer) => router.push(customerRoutes.customer(orgSlug, customer.id))}
      />
    </>
  );
}

/** "Edit" on the 360 view; the action refreshes the page with the saved profile. */
export function EditCustomerButton({
  orgSlug,
  customer,
}: {
  readonly orgSlug: string;
  readonly customer: CustomerDto;
}) {
  const t = useTranslations('dashboard.customers.profile');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" leadingIcon={<Pencil />} onClick={() => setOpen(true)}>
        {t('edit')}
      </Button>
      <CustomerFormDialog
        orgSlug={orgSlug}
        mode={{ kind: 'edit', customer }}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => undefined}
      />
    </>
  );
}
