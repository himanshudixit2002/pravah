import { type CustomerId, type OrganizationId, type UserId } from '@pravah/kernel';
import { type AddressProps } from '../../domain/address';
import { sameContact, type Contact } from '../../domain/contact';
import { type CustomerProps } from '../../domain/customer';
import { type LinkVerificationProps } from '../../domain/link-verification';
import { type SegmentProps } from '../../domain/segment';
import { daysAgo, type SegmentFacts } from '../../domain/segment-dsl';
import { summarizeBalances, type CustomerStats, type InvoiceBalance } from '../../domain/stats';

export interface VerifiedContact {
  readonly userId: UserId;
  readonly contact: Contact;
  readonly verifiedAt: Date;
}

/** What `customers_my_linked_businesses` joins from `organizations`; demos register it explicitly. */
export interface OrganizationRef {
  readonly slug: string;
  readonly name: string;
}

export function isLiveCustomer(customer: CustomerProps): boolean {
  return customer.status === 'active' && customer.deletedAt === null;
}

export function holdsContact(customer: CustomerProps, contact: Contact): boolean {
  return contact.type === 'phone'
    ? customer.phone === contact.value
    : customer.email === contact.value;
}

function byCreatedAsc(
  a: { createdAt: Date; id: string },
  b: { createdAt: Date; id: string },
): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * One store mirrors every table of the module, so the in-memory adapters can do what the SQL functions
 * do across tables (merge repoints addresses and balances, linking spans organizations).
 */
export class InMemoryCustomersStore {
  readonly customers = new Map<string, CustomerProps>();
  readonly addresses = new Map<string, AddressProps>();
  readonly segments = new Map<string, SegmentProps>();
  /** Keyed by customer id. */
  readonly stats = new Map<string, CustomerStats>();
  /** Keyed by invoice id. */
  readonly balances = new Map<string, InvoiceBalance>();
  readonly verifications = new Map<string, LinkVerificationProps>();
  readonly verifiedContacts: VerifiedContact[] = [];
  private readonly organizations = new Map<string, OrganizationRef>();

  registerOrganization(id: OrganizationId, ref: OrganizationRef): void {
    this.organizations.set(id, ref);
  }

  organizationRef(id: OrganizationId): OrganizationRef {
    return this.organizations.get(id) ?? { slug: id, name: 'Business' };
  }

  customersOf(organizationId: OrganizationId, liveOnly = true): CustomerProps[] {
    return [...this.customers.values()].filter(
      (c) => c.organizationId === organizationId && (!liveOnly || isLiveCustomer(c)),
    );
  }

  customer(organizationId: OrganizationId, id: CustomerId): CustomerProps | null {
    const found = this.customers.get(id);
    return found?.organizationId === organizationId ? found : null;
  }

  /** Follows `mergedIntoId` so facts and stats of a merged row land on the survivor. */
  resolveMerged(organizationId: OrganizationId, id: CustomerId): CustomerProps | null {
    let current = this.customer(organizationId, id);
    for (let hops = 0; current !== null && current.mergedIntoId !== null && hops < 10; hops += 1) {
      current = this.customer(organizationId, current.mergedIntoId);
    }
    return current;
  }

  addressesOf(customerId: CustomerId): AddressProps[] {
    return [...this.addresses.values()]
      .filter((a) => a.customerId === customerId)
      .sort(byCreatedAsc);
  }

  cityOf(customerId: CustomerId): string | null {
    const addresses = this.addressesOf(customerId);
    return (addresses.find((a) => a.isDefault) ?? addresses[0])?.city ?? null;
  }

  liveSegments(organizationId: OrganizationId): SegmentProps[] {
    return [...this.segments.values()]
      .filter((s) => s.organizationId === organizationId && s.deletedAt === null)
      .sort(byCreatedAsc);
  }

  statsOf(customerId: CustomerId): CustomerStats | null {
    return this.stats.get(customerId) ?? null;
  }

  balancesOf(customerId: CustomerId): InvoiceBalance[] {
    return [...this.balances.values()].filter((b) => b.customerId === customerId);
  }

  /** Re-sums the stats row from the balances, as `app.customers_resum_stats` does. */
  resumStats(organizationId: OrganizationId, customerId: CustomerId, now: Date): CustomerStats {
    const summary = summarizeBalances(organizationId, customerId, this.balancesOf(customerId), now);
    this.stats.set(customerId, summary);
    return summary;
  }

  factsFor(customer: CustomerProps, now: Date): SegmentFacts {
    const stats = this.statsOf(customer.id);
    return {
      lifetimeSpendMinor: stats?.lifetimeSpend.amount ?? 0n,
      visitCount: stats?.visitCount ?? 0,
      lastPurchaseDaysAgo: daysAgo(stats?.lastPurchaseAt ?? null, now),
      firstPurchaseDaysAgo: daysAgo(stats?.firstPurchaseAt ?? null, now),
      tags: customer.tags,
      city: this.cityOf(customer.id),
      isB2b: customer.isB2b,
    };
  }

  hasVerified(userId: UserId, contact: Contact): boolean {
    return this.verifiedContacts.some(
      (v) => v.userId === userId && sameContact(v.contact, contact),
    );
  }

  addVerified(userId: UserId, contact: Contact, at: Date): void {
    if (!this.hasVerified(userId, contact))
      this.verifiedContacts.push({ userId, contact, verifiedAt: at });
  }

  verifiedContactsOf(userId: UserId): Contact[] {
    return this.verifiedContacts.filter((v) => v.userId === userId).map((v) => v.contact);
  }
}
