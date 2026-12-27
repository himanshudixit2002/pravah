import { type UnitCode } from '@pravah/kernel';
import { type FinancePlan } from './finance-types';
import { type GrowthPlan } from './growth-types';

/**
 * The demo world: plain data describing everything the seed creates, built deterministically from a
 * seed and an anchor instant (`buildDemoWorld`). Records refer to each other by stable keys, never
 * by database ids; the steps resolve keys to the ids the modules return (`SeedState`).
 */

export const BUSINESS_KEYS = [
  'chai-point',
  'sharma-kirana',
  'glow-salon',
  'meera-boutique',
  'fixit-repairs',
  'sweet-tooth',
] as const;
export type BusinessKey = (typeof BUSINESS_KEYS)[number];

export type BusinessType = 'retail' | 'food_beverage' | 'services';
export type PlanCode = 'starter' | 'growth' | 'pro';
/** How the business pays the platform: the brief asks for one Pro trial and one past-due. */
export type SubscriptionScenario = 'free' | 'active' | 'trial' | 'past_due';
export type SystemRoleKey =
  | 'owner'
  | 'admin'
  | 'manager'
  | 'accountant'
  | 'cashier'
  | 'inventory'
  | 'marketing'
  | 'viewer';
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type DemoLocale = 'en-IN' | 'hi-IN';
export type VerificationScenario = 'approved' | 'pending' | 'none';

export interface DemoAddress {
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly state: string;
  readonly stateCode: string;
  readonly postalCode: string;
  readonly country: 'IN';
}

export interface DemoTimeRange {
  readonly open: string;
  readonly close: string;
}

export interface DemoOpeningHours {
  readonly weekly: Partial<Record<Weekday, readonly DemoTimeRange[]>>;
  readonly holidays: readonly string[];
}

/** A deterministic picture: a product shot, a logo, a prize or a receipt photo. */
export interface DemoImageSpec {
  readonly key: string;
  /** Up to two characters drawn large in the middle. */
  readonly initials: string;
  readonly background: string;
  readonly accent: string;
  readonly motif: 'circle' | 'diamond' | 'stripes' | 'dots' | 'cup' | 'leaf';
  readonly size: number;
  readonly fileName: string;
  readonly altText: string;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export type AccountKind = 'platform_admin' | 'owner' | 'staff' | 'accountant' | 'customer';

/**
 * A sign-in account. Every account has an e-mail and the shared demo password, so the seed can sign
 * in as anyone without an SMS provider; customers also carry one of the test OTP phone numbers of
 * `supabase/config.toml` (code 123456) and sign in by phone in the apps.
 */
export interface DemoAccount {
  readonly key: string;
  readonly kind: AccountKind;
  readonly displayName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly password: string;
  readonly locale: DemoLocale;
  readonly signInMethod: 'password' | 'phone_otp';
}

export interface DemoMembership {
  readonly accountKey: string;
  readonly roleKey: SystemRoleKey;
  /** `null` means every branch; a cashier is scoped to one. */
  readonly branchCodes: readonly string[] | null;
  readonly title: string;
}

// ---------------------------------------------------------------------------
// Organizations
// ---------------------------------------------------------------------------

export interface DemoBranch {
  readonly code: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly address: DemoAddress;
  readonly latitude: number;
  readonly longitude: number;
  readonly phone: string;
  readonly email: string | null;
  readonly openingHours: DemoOpeningHours;
}

export interface DemoOrganizationSettings {
  readonly seriesPrefix: string;
  readonly defaultDueDays: number;
  readonly lateFeeBasisPoints: number | null;
  readonly footerNote: string;
  readonly terms: string;
  readonly deliveryMode: 'enquiry' | 'pay_at_store' | 'pay_on_delivery' | 'pay_online';
  readonly serviceAreas: readonly string[];
}

export interface DemoOrganization {
  readonly key: BusinessKey;
  readonly displayName: string;
  readonly legalName: string;
  readonly slug: string;
  readonly businessType: BusinessType;
  readonly categoryKeys: readonly string[];
  readonly city: string;
  readonly state: string;
  readonly stateCode: string;
  readonly story: string;
  readonly brandColor: string;
  readonly contact: {
    readonly phone: string;
    readonly whatsapp: string;
    readonly email: string;
    readonly website: string;
    readonly socialLinks: Readonly<Record<string, string>>;
  };
  readonly pan: string;
  readonly gstin: string;
  readonly plan: {
    readonly code: PlanCode;
    readonly scenario: SubscriptionScenario;
    /** The higher tier a trial runs on before converting to `code`. */
    readonly trialPlanCode: PlanCode | null;
  };
  readonly branches: readonly DemoBranch[];
  readonly ownerAccountKey: string;
  readonly members: readonly DemoMembership[];
  readonly settings: DemoOrganizationSettings;
  readonly verification: VerificationScenario;
  readonly chartTemplate: 'food' | 'retail' | 'services';
  readonly logo: DemoImageSpec;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface DemoCategory {
  readonly key: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly platformCategoryKey: string | null;
}

export interface DemoVariant {
  readonly key: string;
  readonly name: string | null;
  readonly options: Readonly<Record<string, string>>;
  readonly sku: string;
  readonly barcode: string | null;
  readonly priceMinor: bigint;
  readonly mrpMinor: bigint | null;
  readonly costMinor: bigint | null;
  readonly isDefault: boolean;
  readonly trackInventory: boolean;
  /** Decimal quantity in the product unit, or null for no threshold. */
  readonly reorderLevel: string | null;
}

export interface DemoProduct {
  readonly key: string;
  readonly name: string;
  readonly type: 'product' | 'service';
  readonly categoryKey: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly unit: UnitCode;
  readonly hsnSac: string;
  readonly taxRateBasisPoints: number;
  readonly optionAxes: readonly { readonly name: string; readonly values: readonly string[] }[];
  readonly variants: readonly DemoVariant[];
  readonly image: DemoImageSpec;
  readonly publish: boolean;
  readonly featured: boolean;
  /** Perishable stock received in batches with expiry dates (Pro: `inventory.advanced`). */
  readonly shelfLifeDays: number | null;
}

export interface DemoCollection {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly productKeys: readonly string[];
  readonly isFeatured: boolean;
}

export interface DemoCatalog {
  readonly categories: readonly DemoCategory[];
  readonly products: readonly DemoProduct[];
  readonly collections: readonly DemoCollection[];
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export interface DemoCustomer {
  readonly key: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly isB2b: boolean;
  readonly birthday: string | null;
  readonly tags: readonly string[];
  readonly notes: string | null;
  readonly consent: { readonly marketing: boolean; readonly whatsapp: boolean };
  readonly address: DemoAddress | null;
  /** The buyer's GST state: inter-state sales go to customers whose state differs. */
  readonly stateCode: string;
  /** The demo user who links this record by verifying the phone, if any. */
  readonly accountKey: string | null;
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export interface DemoBatch {
  readonly batchNumber: string;
  readonly manufacturedDate: string;
  readonly expiryDate: string;
}

export interface DemoStockLine {
  readonly productKey: string;
  readonly variantKey: string;
  readonly branchCode: string;
  readonly quantity: string;
  readonly unitCostMinor: bigint;
  readonly batch: DemoBatch | null;
}

export interface DemoTransfer {
  readonly key: string;
  readonly fromBranchCode: string;
  readonly toBranchCode: string;
  readonly lines: readonly {
    readonly productKey: string;
    readonly variantKey: string;
    readonly quantity: string;
  }[];
  readonly notes: string;
  /** `received` is dispatched and received; `in_transit` stops after dispatch. */
  readonly outcome: 'received' | 'in_transit';
}

export interface DemoInventoryPlan {
  readonly settings: {
    readonly valuationMethod: 'fifo' | 'weighted_average';
    readonly allowNegativeStock: boolean;
    readonly expiryAlertDays: number;
  };
  readonly openingDate: string;
  readonly opening: readonly DemoStockLine[];
  readonly reorderOverrides: readonly {
    readonly productKey: string;
    readonly variantKey: string;
    readonly branchCode: string;
    readonly reorderLevel: string;
  }[];
  readonly transfers: readonly DemoTransfer[];
}

// ---------------------------------------------------------------------------
// The whole world
// ---------------------------------------------------------------------------

/** Everything one business owns in the demo. */
export interface DemoBusiness {
  readonly organization: DemoOrganization;
  readonly catalog: DemoCatalog;
  readonly customers: readonly DemoCustomer[];
  readonly inventory: DemoInventoryPlan;
  readonly finance: FinancePlan;
}

export interface DemoWorld {
  readonly seed: number;
  /** The instant the world is anchored at; every date is relative to its IST day. */
  readonly anchor: Date;
  /** Number of days of trading history (the brief asks for 90). */
  readonly historyDays: number;
  readonly accounts: readonly DemoAccount[];
  readonly businesses: readonly DemoBusiness[];
  readonly growth: GrowthPlan;
}
