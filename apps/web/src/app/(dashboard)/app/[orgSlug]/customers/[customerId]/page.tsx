import { Badge } from '@pravah/ui-web/components/badge';
import type { Metadata, Route } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { EditCustomerButton } from '@/features/customers/components/customer-dialogs';
import { AddressesCard } from '@/features/customers/components/customer-360/addresses';
import { DeleteCustomerButton } from '@/features/customers/components/customer-360/delete-button';
import {
  CustomerProfileCard,
  CustomerStatsStrip,
} from '@/features/customers/components/customer-360/profile';
import {
  LoyaltyCard,
  PurchasesCard,
  RewardsCard,
} from '@/features/customers/components/customer-360/sections';
import { NotesCard, TagsCard } from '@/features/customers/components/customer-360/tags-notes';
import { loadCustomer360 } from '@/features/customers/server/load';
import { customerRoutes } from '@/features/sales/common/routes';
import { indianStateOptions } from '@/features/sales/server/states';
import { dashboardBase } from '@/navigation/dashboard';

type Props = PageProps<'/app/[orgSlug]/customers/[customerId]'>;

const CustomerId = z.uuid();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orgSlug, customerId } = await params;
  if (!CustomerId.safeParse(customerId).success) return {};
  const data = await loadCustomer360(orgSlug, customerId);
  return { title: data.profile.customer.displayName };
}

/**
 * Customer 360: profile and consent, purchase stats, addresses, tags, notes, segments, purchases
 * and statement (sales, accounting), loyalty (engagement) and rewards history (rewards).
 */
export default async function Customer360Page({ params }: Props) {
  const { orgSlug, customerId } = await params;
  if (!CustomerId.safeParse(customerId).success) notFound();
  const [data, tList] = await Promise.all([
    loadCustomer360(orgSlug, customerId),
    getTranslations('dashboard.customers.list'),
  ]);
  const { profile, permissions, timeZone } = data;
  const { customer } = profile;
  const statementHref = data.canViewLedger
    ? (`${dashboardBase(orgSlug)}/accounting/ledgers/customer/${encodeURIComponent(customer.id)}` as Route)
    : null;

  return (
    <PageShell
      title={customer.displayName}
      breadcrumbs={[
        { label: tList('title'), href: customerRoutes.customers(orgSlug) },
        { label: customer.displayName },
      ]}
      badge={
        <span className="flex flex-wrap gap-1">
          {customer.isB2b ? <Badge variant="info">{tList('b2b')}</Badge> : null}
          {customer.linked ? <Badge variant="success">{tList('linked')}</Badge> : null}
        </span>
      }
      actions={
        permissions.manage ? (
          <>
            <DeleteCustomerButton
              orgSlug={orgSlug}
              customerId={customer.id}
              version={customer.version}
              name={customer.displayName}
            />
            <EditCustomerButton orgSlug={orgSlug} customer={customer} />
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <CustomerStatsStrip stats={profile.stats} timeZone={timeZone} />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            <PurchasesCard
              orgSlug={orgSlug}
              customerId={customer.id}
              purchases={data.purchases}
              canCreateInvoice={data.canCreateInvoice}
              statementHref={statementHref}
              timeZone={timeZone}
            />
            <div className="grid gap-6 md:grid-cols-2">
              <LoyaltyCard loyalty={data.loyalty} />
              <RewardsCard rewards={data.rewards} timeZone={timeZone} />
            </div>
            <NotesCard
              orgSlug={orgSlug}
              customerId={customer.id}
              notes={customer.notes}
              canManage={permissions.manage}
            />
          </div>
          <div className="flex flex-col gap-6">
            <CustomerProfileCard orgSlug={orgSlug} profile={profile} timeZone={timeZone} />
            <TagsCard
              orgSlug={orgSlug}
              customerId={customer.id}
              tags={customer.tags}
              canManage={permissions.manage}
            />
            <AddressesCard
              orgSlug={orgSlug}
              customerId={customer.id}
              addresses={profile.addresses}
              states={indianStateOptions()}
              canManage={permissions.manage}
            />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
