import { type Loaded } from '../model/loaded';
import {
  type BusinessProfileView,
  type ContactView,
  type ImageView,
  type LocalizedName,
  type LocationView,
  type OrderingMode,
  type RatingView,
  type SocialPlatform,
  type StorefrontView,
  type ThemePreset,
  type WeeklyHours,
} from '../model/types';

/**
 * What the storefront page renders, from two sources: the business's own public profile
 * (organizations, always there for an active business) and its showcase (marketplace: theme, hero,
 * products, offers, ratings), which may not be connected yet. Showcase values win where both have
 * one (the storefront settings are what the business chose to publish).
 */
export interface StorefrontPageModel {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tagline: string | null;
  readonly story: string | null;
  readonly logo: ImageView | null;
  readonly cover: ImageView | null;
  readonly categoryName: LocalizedName | null;
  readonly city: string | null;
  readonly isVerified: boolean;
  /** `null` until the marketplace (ratings, open-now, followers) is connected. */
  readonly rating: RatingView | null;
  readonly isOpenNow: boolean | null;
  readonly followerCount: number | null;
  readonly themePreset: ThemePreset;
  readonly orderingMode: OrderingMode;
  readonly contact: ContactView;
  readonly social: Partial<Record<SocialPlatform, string>>;
  readonly hours: WeeklyHours;
  readonly holidays: readonly string[];
  readonly timezone: string;
  readonly locations: readonly LocationView[];
  readonly showcase: Loaded<StorefrontView>;
}

export function storefrontModel(profile: BusinessProfileView, showcase: Loaded<StorefrontView>): StorefrontPageModel {
  const base = {
    id: profile.id,
    slug: profile.slug,
    name: profile.name,
    story: profile.story,
    logo: profile.logo,
    isVerified: profile.isVerified,
    timezone: profile.timezone,
    showcase,
  };
  if (showcase.status === 'not-connected') {
    return {
      ...base,
      tagline: null,
      cover: null,
      categoryName: null,
      city: profile.locations.find((location) => location.isPrimary)?.city ?? profile.locations[0]?.city ?? null,
      rating: null,
      isOpenNow: null,
      followerCount: null,
      themePreset: 'calm',
      orderingMode: profile.orderingMode,
      contact: profile.contact,
      social: profile.social,
      hours: profile.hours,
      holidays: profile.holidays,
      locations: profile.locations,
    };
  }
  const { business, hero, story } = showcase.value;
  return {
    ...base,
    name: business.name,
    tagline: hero.subtitle ?? business.tagline,
    story: story ?? profile.story,
    logo: business.logo ?? profile.logo,
    cover: hero.image ?? business.cover,
    categoryName: business.categoryName,
    city: business.city,
    isVerified: business.isVerified,
    rating: business.rating,
    isOpenNow: business.isOpenNow,
    followerCount: business.followerCount,
    themePreset: business.themePreset,
    orderingMode: business.orderingMode,
    contact: business.contact,
    social: Object.keys(business.social).length > 0 ? business.social : profile.social,
    hours: business.hours,
    holidays: business.holidays,
    timezone: business.timezone,
    locations: business.locations.length > 0 ? business.locations : profile.locations,
  };
}
