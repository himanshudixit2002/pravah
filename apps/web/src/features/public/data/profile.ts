import { type PublicProfileDto } from '@pravah/organizations';
import {
  SOCIAL_PLATFORMS,
  WEEKDAYS,
  type BusinessProfileView,
  type ImageView,
  type LocationView,
  type OrderingMode,
  type SocialPlatform,
  type WeeklyHours,
} from '../model/types';

/**
 * Maps the organizations module's public profile onto the storefront's identity view. Pure: the
 * logo is resolved by the caller, so this is unit-tested without a database.
 */
const ORDERING_BY_DELIVERY_MODE: Record<PublicProfileDto['delivery']['mode'], OrderingMode> = {
  enquiry: 'enquiry',
  pay_at_store: 'pay_at_store_or_delivery',
  pay_on_delivery: 'pay_at_store_or_delivery',
  pay_online: 'pay_online',
};

type Branch = PublicProfileDto['branches'][number];

function toLocation(branch: Branch, index: number): LocationView {
  return {
    id: branch.id,
    name: branch.name,
    line1: branch.address.line1,
    line2: branch.address.line2,
    city: branch.address.city,
    state: branch.address.state,
    postalCode: branch.address.postalCode,
    location:
      branch.latitude !== null && branch.longitude !== null
        ? { latitude: branch.latitude, longitude: branch.longitude }
        : null,
    phone: branch.phone,
    // The organizations module lists the default branch first.
    isPrimary: index === 0,
  };
}

function toHours(branch: Branch | undefined): WeeklyHours {
  if (!branch) return {};
  const hours: Partial<Record<(typeof WEEKDAYS)[number], { open: string; close: string }[]>> = {};
  for (const day of WEEKDAYS) {
    const ranges = branch.openingHours.weekly[day];
    if (ranges && ranges.length > 0) hours[day] = ranges.map((range) => ({ open: range.open, close: range.close }));
  }
  return hours;
}

function toSocial(links: Readonly<Record<string, string>>): Partial<Record<SocialPlatform, string>> {
  const social: Partial<Record<SocialPlatform, string>> = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const url = links[platform];
    if (url) social[platform] = url;
  }
  return social;
}

export function toBusinessProfile(profile: PublicProfileDto, logo: ImageView | null): BusinessProfileView {
  const primary = profile.branches[0];
  return {
    id: profile.id,
    slug: profile.slug,
    name: profile.displayName,
    story: profile.story,
    categories: [...profile.categoryKeys],
    logo,
    isVerified: profile.isVerified,
    timezone: profile.timezone,
    contact: {
      phone: profile.contact.phone ?? primary?.phone ?? null,
      whatsapp: profile.contact.whatsapp,
      email: profile.contact.email,
      website: profile.contact.website,
      showCall: true,
      showWhatsapp: true,
      showDirections: true,
    },
    social: toSocial(profile.contact.socialLinks),
    orderingMode: ORDERING_BY_DELIVERY_MODE[profile.delivery.mode],
    locations: profile.branches.map(toLocation),
    hours: toHours(primary),
    holidays: primary ? [...primary.openingHours.holidays] : [],
  };
}
