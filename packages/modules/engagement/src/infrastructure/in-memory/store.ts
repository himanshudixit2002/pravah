import {
  type Clock,
  type CustomerId,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type DrawProps, type DrawResultRow } from '../../domain/draw/draw';
import { type DrawEntryProps } from '../../domain/draw/entry';
import { type DrawProof } from '../../domain/draw/proof';
import { type InstantWinConfigProps } from '../../domain/instant-win/config';
import { type InstantWinPlayProps } from '../../domain/instant-win/play';
import { type LoyaltyAccountProps } from '../../domain/loyalty/account';
import { type PointsLedgerEntry } from '../../domain/loyalty/ledger';
import { type LoyaltyProgramProps } from '../../domain/loyalty/program';
import { type DrawRunState, type LedgerWrite } from '../../domain/ports';
import { type PrizeProps } from '../../domain/prize';
import { type ReferralCodeProps, type ReferralProps } from '../../domain/referral/referral';
import { type WinnerProps } from '../../domain/winner';

/** A stored entry plus what commit adds: the per-draw participant key. */
export interface StoredEntry extends DrawEntryProps {
  readonly participantKey: string | null;
}

/** What engagement needs to know about a customer (the in-memory stand-in for customers). */
export interface StoredCustomer {
  readonly customerId: CustomerId;
  readonly organizationId: OrganizationId;
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly userId: UserId | null;
  readonly visitCount: number;
  readonly mergedIntoId: CustomerId | null;
}

export interface StoredFreeEntry {
  readonly drawId: string;
  readonly customerId: CustomerId;
  readonly entryId: string;
  readonly userId: UserId;
  readonly regionCode: string | null;
  readonly at: Date;
}

export interface StoredMultiplier {
  readonly organizationId: OrganizationId;
  readonly invoiceId: string;
  readonly multiplierBp: number;
  readonly grantRef: string;
}

export interface StoredProof {
  readonly organizationId: OrganizationId;
  readonly proof: DrawProof;
  readonly publishedAt: Date;
}

/**
 * The tables of the engagement migration as plain maps. One store backs every in-memory adapter, so a
 * test sees the same data from repositories, read models and handlers, as with the real database.
 */
export class InMemoryEngagementStore {
  readonly prizes = new Map<string, PrizeProps>();
  readonly draws = new Map<string, DrawProps>();
  readonly secrets = new Map<string, string>();
  readonly entries = new Map<string, StoredEntry>();
  readonly runStates = new Map<string, DrawRunState>();
  readonly results = new Map<string, readonly DrawResultRow[]>();
  readonly proofs = new Map<string, StoredProof>();
  readonly winners = new Map<string, WinnerProps>();
  readonly freeEntries: StoredFreeEntry[] = [];
  readonly instantWinConfigs = new Map<string, InstantWinConfigProps>();
  readonly plays = new Map<string, InstantWinPlayProps>();
  readonly programs = new Map<string, LoyaltyProgramProps>();
  readonly accounts = new Map<string, LoyaltyAccountProps>();
  /** Insertion order is the ledger sequence. */
  readonly ledger: PointsLedgerEntry[] = [];
  readonly multipliers: StoredMultiplier[] = [];
  readonly redemptions = new Map<string, LedgerWrite>();
  readonly referralCodes = new Map<string, ReferralCodeProps>();
  readonly referrals = new Map<string, ReferralProps>();
  readonly customers = new Map<string, StoredCustomer>();
  readonly organizations = new Map<string, string>();

  constructor(
    readonly clock: Clock,
    readonly ids: IdGenerator,
  ) {}

  static key(...parts: readonly string[]): string {
    return parts.join(':');
  }

  /** Follows `merged_into` like `app.customers_resolve_merged`, so late facts land on the survivor. */
  resolveCustomer(organizationId: OrganizationId, customerId: CustomerId): CustomerId {
    let current = customerId;
    for (let hops = 0; hops < 10; hops++) {
      const row = this.customers.get(current);
      if (row?.organizationId !== organizationId || row.mergedIntoId === null) return current;
      current = row.mergedIntoId;
    }
    return current;
  }

  organizationName(organizationId: OrganizationId): string {
    return this.organizations.get(organizationId) ?? 'Business';
  }

  /** Test and demo setup: a business and its customers. */
  registerOrganization(organizationId: OrganizationId, name: string): void {
    this.organizations.set(organizationId, name);
  }

  registerCustomer(
    customer: Omit<StoredCustomer, 'visitCount' | 'mergedIntoId'> & Partial<StoredCustomer>,
  ): void {
    this.customers.set(customer.customerId, { visitCount: 0, mergedIntoId: null, ...customer });
  }

  /** Customers of any business linked to the user (what `auth.uid()` RLS policies see). */
  customersOfUser(userId: UserId): StoredCustomer[] {
    return [...this.customers.values()].filter(
      (c) => c.userId === userId && c.mergedIntoId === null,
    );
  }
}
