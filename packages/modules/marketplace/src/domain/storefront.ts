import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import {
  EMPTY_HOURS,
  validateHolidays,
  validateWeeklyHours,
  type Holiday,
  type WeeklyHours,
} from './opening-hours';
import {
  DEFAULT_CONTACT,
  EMPTY_HERO,
  EMPTY_SEO,
  defaultDelivery,
  validateContact,
  validateDelivery,
  validateHero,
  validateSeo,
  validateServiceAreas,
  validateSocial,
  type ContactSettings,
  type DeliveryOptions,
  type HeroSettings,
  type SeoSettings,
  type ServiceArea,
  type SocialLinks,
} from './storefront-settings';
import {
  DEFAULT_THEME_PRESET,
  MARKETPLACE_LIMITS,
  ORDERING_MODES,
  THEME_PRESETS,
  type FileId,
  type OrderingMode,
  type ThemePreset,
} from './types';
import { invalid, optionalText, uniqueIds } from './validation';

/** Everything a business edits about its public storefront. */
export interface StorefrontSettings {
  readonly themePreset: ThemePreset;
  readonly hero: HeroSettings;
  readonly story: string | null;
  readonly galleryFileIds: readonly FileId[];
  readonly social: SocialLinks;
  readonly contact: ContactSettings;
  readonly hours: WeeklyHours;
  readonly holidays: readonly Holiday[];
  readonly serviceAreas: readonly ServiceArea[];
  readonly delivery: DeliveryOptions;
  readonly orderingMode: OrderingMode;
  /** Unpublished storefronts take the business off the marketplace (directory, search, pages). */
  readonly isPublished: boolean;
  readonly seo: SeoSettings;
}

export interface StorefrontProps extends StorefrontSettings {
  readonly organizationId: OrganizationId;
  /** 0 until the first save. */
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Every key optional and explicitly `undefined`-able, matching what Zod `.partial()` produces. */
export type StorefrontPatch = {
  readonly [K in keyof StorefrontSettings]?: StorefrontSettings[K] | undefined;
};

export function defaultStorefrontSettings(currency = 'INR'): StorefrontSettings {
  return {
    themePreset: DEFAULT_THEME_PRESET,
    hero: EMPTY_HERO,
    story: null,
    galleryFileIds: [],
    social: {},
    contact: DEFAULT_CONTACT,
    hours: EMPTY_HOURS,
    holidays: [],
    serviceAreas: [],
    delivery: defaultDelivery(currency),
    orderingMode: 'enquiry',
    isPublished: true,
    seo: EMPTY_SEO,
  };
}

/** Validates and normalises a full settings document (every invariant of the storefront). */
export function validateStorefrontSettings(
  settings: StorefrontSettings,
): Result<StorefrontSettings, DomainError> {
  if (!THEME_PRESETS.includes(settings.themePreset)) {
    return err(invalid('themePreset', 'unknown preset'));
  }
  if (!ORDERING_MODES.includes(settings.orderingMode)) {
    return err(invalid('orderingMode', 'unknown ordering mode'));
  }
  const hero = validateHero(settings.hero);
  if (!hero.ok) return hero;
  const story = optionalText('story', settings.story, MARKETPLACE_LIMITS.storyMax);
  if (!story.ok) return story;
  const gallery = uniqueIds<FileId>(
    'galleryFileIds',
    settings.galleryFileIds,
    MARKETPLACE_LIMITS.galleryMax,
  );
  if (!gallery.ok) return gallery;
  const social = validateSocial(settings.social);
  if (!social.ok) return social;
  const contact = validateContact(settings.contact);
  if (!contact.ok) return contact;
  const hours = validateWeeklyHours(settings.hours);
  if (!hours.ok) return hours;
  const holidays = validateHolidays(settings.holidays);
  if (!holidays.ok) return holidays;
  const areas = validateServiceAreas(settings.serviceAreas);
  if (!areas.ok) return areas;
  const delivery = validateDelivery(settings.delivery);
  if (!delivery.ok) return delivery;
  if (delivery.value.homeDelivery && areas.value.length === 0) {
    return err(invalid('serviceAreas', 'home delivery needs at least one service area'));
  }
  const seo = validateSeo(settings.seo);
  if (!seo.ok) return seo;
  return ok({
    themePreset: settings.themePreset,
    hero: hero.value,
    story: story.value,
    galleryFileIds: gallery.value,
    social: social.value,
    contact: contact.value,
    hours: hours.value,
    holidays: holidays.value,
    serviceAreas: areas.value,
    delivery: delivery.value,
    orderingMode: settings.orderingMode,
    isPublished: settings.isPublished,
    seo: seo.value,
  });
}

/**
 * The storefront of one organization (one row, keyed by the organization). Plan rules (custom theme
 * presets) are checked by the use case through the `EntitlementService`; the aggregate only knows
 * whether the chosen preset is a custom one.
 */
export class Storefront {
  private constructor(private state: StorefrontProps) {}

  /** The unsaved default a business starts from (version 0). */
  static initial(organizationId: OrganizationId, now: Date, currency = 'INR'): Storefront {
    return new Storefront({
      ...defaultStorefrontSettings(currency),
      organizationId,
      version: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  static rehydrate(props: StorefrontProps): Storefront {
    return new Storefront(props);
  }

  get props(): StorefrontProps {
    return this.state;
  }

  get version(): number {
    return this.state.version;
  }

  /** A preset other than the free default (needs `marketplace.custom_theme`). */
  get usesCustomTheme(): boolean {
    return this.state.themePreset !== DEFAULT_THEME_PRESET;
  }

  /** Applies the keys present in the patch and re-validates the whole document. */
  update(patch: StorefrontPatch, now: Date): Result<void, DomainError> {
    const merged: StorefrontSettings = {
      themePreset: patch.themePreset ?? this.state.themePreset,
      hero: patch.hero ?? this.state.hero,
      story: patch.story === undefined ? this.state.story : patch.story,
      galleryFileIds: patch.galleryFileIds ?? this.state.galleryFileIds,
      social: patch.social ?? this.state.social,
      contact: patch.contact ?? this.state.contact,
      hours: patch.hours ?? this.state.hours,
      holidays: patch.holidays ?? this.state.holidays,
      serviceAreas: patch.serviceAreas ?? this.state.serviceAreas,
      delivery: patch.delivery ?? this.state.delivery,
      orderingMode: patch.orderingMode ?? this.state.orderingMode,
      isPublished: patch.isPublished ?? this.state.isPublished,
      seo: patch.seo ?? this.state.seo,
    };
    const valid = validateStorefrontSettings(merged);
    if (!valid.ok) return valid;
    this.state = { ...this.state, ...valid.value, updatedAt: now };
    return ok();
  }
}

/** Holiday dates only: what open-now and the SQL mirror compare against. */
export function holidayDates(holidays: readonly Holiday[]): string[] {
  return holidays.map((h) => h.date);
}
