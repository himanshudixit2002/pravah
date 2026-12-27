'use client';

import { useRouter } from 'next/navigation';
import { customerRoutes } from '@/features/sales/common/routes';
import { CustomerForm } from './customer-form';

/** The full-page create form (`/customers/new`, the palette's "Create customer"). */
export function NewCustomerForm({ orgSlug }: { readonly orgSlug: string }) {
  const router = useRouter();
  return (
    <CustomerForm
      orgSlug={orgSlug}
      mode={{ kind: 'create' }}
      onCancel={() => router.push(customerRoutes.customers(orgSlug))}
      onSaved={(customer) => router.push(customerRoutes.customer(orgSlug, customer.id))}
    />
  );
}
