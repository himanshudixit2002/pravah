import { type OrganizationId } from '@pravah/kernel';
import { pointOrNull, type GeoPoint } from './geo';
import { hasAnyHours, type WeeklyHours } from './opening-hours';
import { averageOf, type RatingAggregate } from './rating';
import { holidayDates, type StorefrontProps } from './storefront';
import { DEFAULT_CONTACT, type ContactSettings, type SocialLinks } from './storefront-settings';
import {
  DEFAULT_THEME_PRESET,
  SOCIAL_PLATFORMS,
  type FileId,
  type OrderingMode,
  type SocialPlatform,
  type ThemePreset,
} from './types';
import { isHttpsUrl } from './validation';

export type OrganizationStatus = 'onboarding' | 'active' | 'suspended' | 'closed';

export interface ProfileAddress {
  readonly line1: string | null;
  readonly line2: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly stateCode: string | null;
  readonly postalCode: string | null;
  readonly country: string;
}

export interface ProfileBranch {
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly address: ProfileAddress;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly phone: string | null;
  readonly weeklyHours: WeeklyHours;
  readonly holidays: readonly string[];
}

/** The organization's own contact details (company profile). */
export interface ProfileContact {
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
  readonly website: string | null;
  readonly socialLinks: Readonly<Record<string, string>>;
}

/** What the organizations context knows about a business, as the listing needs it. */
export interface BusinessProfile {
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly story: string | null;
  readonly status: OrganizationStatus;
  readonly isDeleted: boolean;
  readonly categoryKeys: readonly string[];
  readonly logoFileId: string | null;
  readonly brandColor: string | null;
  readonly timezone: string;
  readonly stateCode: string | null;
  readonly contact: ProfileContact;
  readonly verified: boolean;
  readonly joinedAt: Date;
  /** Latest change of the organization or any branch (the stale-listing job compares it). */
  readonly updatedAt: Date;
  readonly branches: readonly ProfileBranch[];
}

/** A public location of the business (an active branch), shown on the storefront map. */
export interface BusinessLocation {
  readonly branchId: string;
  readonly name: string;
  readonly line1: string | null;
  readonly line2: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly postalCode: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly phone: string | null;
  readonly isPrimary: boolean;
}

/** Plan facts the listing shows: Pro's priority placement and custom storefront theme. */
export interface PlanFlags {
  readonly priority: boolean;
  readonly customTheme: boolean;
}

export const NO_PLAN_FLAGS: PlanFlags = { priority: false, customTheme: false };

/**
 * One row of the public business directory (`business_directory`). Every field is public; rows of
 * businesses that are not active, closed, deleted or with an unpublished storefront stay but are
 * not listed, so anonymous readers never see them.
 */
export interface DirectoryEntry {
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly tagline: string | null;
  readonly categories: readonly string[];
  readonly primaryCategory: string | null;
  readonly city: string | null;
  readonly stateCode: string | null;
  readonly location: GeoPoint | null;
  readonly locations: readonly BusinessLocation[];
  /** Storefront contact details over the company profile's; the show flags drive the buttons. */
  readonly contact: ContactSettings;
  readonly social: SocialLinks;
  readonly isVerified: boolean;
  readonly ratingAverage: number;
  readonly ratingCount: number;
  readonly hasLiveOffers: boolean;
  readonly isFeatured: boolean;
  readonly priorityRank: number;
  readonly followerCount: number;
  readonly joinedAt: Date;
  readonly logoFileId: FileId | null;
  readonly coverFileId: FileId | null;
  readonly brandColor: string | null;
  /** The preset the public page renders: the chosen one when the plan allows custom themes. */
  readonly themePreset: ThemePreset;
  readonly orderingMode: OrderingMode;
  readonly hours: WeeklyHours;
  readonly holidays: readonly string[];
  readonly timezone: string;
  readonly isListed: boolean;
  readonly customThemeAllowed: boolean;
  readonly refreshedAt: Date;
}

export interface DirectoryInputs {
  readonly profile: BusinessProfile;
  readonly storefront: StorefrontProps | null;
  readonly rating: RatingAggregate;
  readonly followerCount: number;
  readonly hasLiveOffers: boolean;
  readonly isFeatured: boolean;
  readonly plan: PlanFlags;
  /** Verification never goes back; a stamp the profile has not seen yet still counts. */
  readonly alreadyVerified: boolean;
  readonly now: Date;
}

/** Default active branch first, then the other active branches by name. */
export function activeBranches(branches: readonly ProfileBranch[]): ProfileBranch[] {
  return branches
    .filter((b) => b.isActive)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

export function isListed(profile: BusinessProfile, storefront: StorefrontProps | null): boolean {
  return profile.status === 'active' && !profile.isDeleted && (storefront?.isPublished ?? true);
}

export function effectiveTheme(
  storefront: StorefrontProps | null,
  customThemeAllowed: boolean,
): ThemePreset {
  return customThemeAllowed
    ? (storefront?.themePreset ?? DEFAULT_THEME_PRESET)
    : DEFAULT_THEME_PRESET;
}

/** Storefront values win; blanks fall back to the company profile. */
export function mergeContact(
  profile: ProfileContact,
  storefront: StorefrontProps | null,
): ContactSettings {
  const own = storefront?.contact ?? DEFAULT_CONTACT;
  return {
    phone: own.phone ?? profile.phone,
    whatsapp: own.whatsapp ?? profile.whatsapp,
    email: own.email ?? profile.email,
    website: own.website ?? profile.website,
    showCall: own.showCall,
    showWhatsapp: own.showWhatsapp,
    showDirections: own.showDirections,
  };
}

/** Known platforms with https links only; the storefront's links override the profile's. */
export function mergeSocial(
  profile: ProfileContact,
  storefront: StorefrontProps | null,
): SocialLinks {
  const out: Partial<Record<SocialPlatform, string>> = {};
  for (const [platform, url] of Object.entries(profile.socialLinks)) {
    if (SOCIAL_PLATFORMS.includes(platform as SocialPlatform) && isHttpsUrl(url)) {
      out[platform as SocialPlatform] = url;
    }
  }
  return { ...out, ...(storefront?.social ?? {}) };
}

/**
 * Rebuilds a directory row from its sources (mirrored by `marketplace_refresh_business`): hours and
 * holidays from the storefront when it sets any, else from the primary branch; city and location
 * from the primary branch.
 */
export function buildDirectoryEntry(input: DirectoryInputs): DirectoryEntry {
  const { profile, storefront, plan } = input;
  const branches = activeBranches(profile.branches);
  const primary = branches[0] ?? null;
  const storefrontHours = storefront !== null && hasAnyHours(storefront.hours);
  const storefrontHolidays = storefront !== null && storefront.holidays.length > 0;
  return {
    organizationId: profile.organizationId,
    slug: profile.slug,
    displayName: profile.displayName,
    tagline: storefront?.hero.subtitle ?? null,
    categories: [...profile.categoryKeys],
    primaryCategory: profile.categoryKeys[0] ?? null,
    city: primary?.address.city ?? null,
    stateCode: primary?.address.stateCode ?? profile.stateCode,
    location: primary === null ? null : pointOrNull(primary.latitude, primary.longitude),
    locations: branches.map((b, index) => ({
      branchId: b.id,
      name: b.name,
      line1: b.address.line1,
      line2: b.address.line2,
      city: b.address.city,
      state: b.address.state,
      postalCode: b.address.postalCode,
      latitude: b.latitude,
      longitude: b.longitude,
      phone: b.phone,
      isPrimary: index === 0,
    })),
    contact: mergeContact(profile.contact, storefront),
    social: mergeSocial(profile.contact, storefront),
    isVerified: profile.verified || input.alreadyVerified,
    ratingAverage: averageOf(input.rating),
    ratingCount: input.rating.count,
    hasLiveOffers: input.hasLiveOffers,
    isFeatured: input.isFeatured,
    priorityRank: plan.priority ? 1 : 0,
    followerCount: input.followerCount,
    joinedAt: profile.joinedAt,
    logoFileId: (profile.logoFileId as FileId | null) ?? null,
    coverFileId: storefront?.hero.imageFileId ?? storefront?.galleryFileIds[0] ?? null,
    brandColor: profile.brandColor,
    themePreset: effectiveTheme(storefront, plan.customTheme),
    orderingMode: storefront?.orderingMode ?? 'enquiry',
    hours: storefrontHours ? storefront.hours : (primary?.weeklyHours ?? {}),
    holidays: storefrontHolidays
      ? holidayDates(storefront.holidays)
      : [...(primary?.holidays ?? [])],
    timezone: profile.timezone,
    isListed: isListed(profile, storefront),
    customThemeAllowed: plan.customTheme,
    refreshedAt: input.now,
  };
}
