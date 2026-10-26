import { Money, err, ok, type DomainError, type Result } from '@pravah/kernel';
import {
  MARKETPLACE_LIMITS,
  SERVICE_AREA_KINDS,
  SOCIAL_PLATFORMS,
  type FileId,
  type ServiceAreaKind,
  type SocialPlatform,
} from './types';
import {
  PINCODE_PATTERN,
  invalid,
  optionalEmail,
  optionalHttpsUrl,
  optionalPhone,
  optionalText,
  uniqueIds,
} from './validation';

export interface HeroSettings {
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly imageFileId: FileId | null;
  readonly ctaLabel: string | null;
}

export interface ContactSettings {
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
  readonly website: string | null;
  /** Which contact buttons the storefront shows (call, WhatsApp, directions). */
  readonly showCall: boolean;
  readonly showWhatsapp: boolean;
  readonly showDirections: boolean;
}

export type SocialLinks = Readonly<Partial<Record<SocialPlatform, string>>>;

export interface ServiceArea {
  readonly kind: ServiceAreaKind;
  /** Six-digit PIN code, or a city name. */
  readonly value: string;
}

export interface DeliveryOptions {
  readonly pickup: boolean;
  readonly homeDelivery: boolean;
  readonly deliveryFee: Money;
  readonly minimumOrder: Money;
  /** Orders at or above this amount ship free; `null` means never free. */
  readonly freeDeliveryAbove: Money | null;
  readonly estimatedMinutes: number | null;
}

export interface SeoSettings {
  readonly title: string | null;
  readonly description: string | null;
  readonly keywords: readonly string[];
  readonly ogImageFileId: FileId | null;
}

export const EMPTY_HERO: HeroSettings = {
  title: null,
  subtitle: null,
  imageFileId: null,
  ctaLabel: null,
};

export const DEFAULT_CONTACT: ContactSettings = {
  phone: null,
  whatsapp: null,
  email: null,
  website: null,
  showCall: true,
  showWhatsapp: true,
  showDirections: true,
};

export function defaultDelivery(currency = 'INR'): DeliveryOptions {
  return {
    pickup: true,
    homeDelivery: false,
    deliveryFee: Money.zero(currency),
    minimumOrder: Money.zero(currency),
    freeDeliveryAbove: null,
    estimatedMinutes: null,
  };
}

export const EMPTY_SEO: SeoSettings = {
  title: null,
  description: null,
  keywords: [],
  ogImageFileId: null,
};

export function validateHero(hero: HeroSettings): Result<HeroSettings, DomainError> {
  const title = optionalText('hero.title', hero.title, MARKETPLACE_LIMITS.heroTitleMax);
  if (!title.ok) return title;
  const subtitle = optionalText('hero.subtitle', hero.subtitle, MARKETPLACE_LIMITS.heroSubtitleMax);
  if (!subtitle.ok) return subtitle;
  const cta = optionalText('hero.ctaLabel', hero.ctaLabel, MARKETPLACE_LIMITS.ctaLabelMax);
  if (!cta.ok) return cta;
  const image =
    hero.imageFileId === null
      ? ok([])
      : uniqueIds<FileId>('hero.imageFileId', [hero.imageFileId], 1);
  if (!image.ok) return image;
  return ok({
    title: title.value,
    subtitle: subtitle.value,
    imageFileId: image.value[0] ?? null,
    ctaLabel: cta.value,
  });
}

export function validateContact(contact: ContactSettings): Result<ContactSettings, DomainError> {
  const phone = optionalPhone('contact.phone', contact.phone);
  if (!phone.ok) return phone;
  const whatsapp = optionalPhone('contact.whatsapp', contact.whatsapp);
  if (!whatsapp.ok) return whatsapp;
  const email = optionalEmail('contact.email', contact.email);
  if (!email.ok) return email;
  const website = optionalHttpsUrl('contact.website', contact.website, MARKETPLACE_LIMITS.urlMax);
  if (!website.ok) return website;
  return ok({
    phone: phone.value,
    whatsapp: whatsapp.value,
    email: email.value,
    website: website.value,
    showCall: contact.showCall,
    showWhatsapp: contact.showWhatsapp,
    showDirections: contact.showDirections,
  });
}

export function validateSocial(social: SocialLinks): Result<SocialLinks, DomainError> {
  const out: Partial<Record<SocialPlatform, string>> = {};
  for (const [platform, url] of Object.entries(social) as [string, string | undefined][]) {
    if (!SOCIAL_PLATFORMS.includes(platform as SocialPlatform)) {
      return err(invalid('social', `unknown platform ${platform}`));
    }
    const checked = optionalHttpsUrl(`social.${platform}`, url, MARKETPLACE_LIMITS.urlMax);
    if (!checked.ok) return checked;
    if (checked.value !== null) out[platform as SocialPlatform] = checked.value;
  }
  return ok(out);
}

export function validateServiceAreas(
  areas: readonly ServiceArea[],
): Result<ServiceArea[], DomainError> {
  if (areas.length > MARKETPLACE_LIMITS.serviceAreasMax) {
    return err(invalid('serviceAreas', `at most ${MARKETPLACE_LIMITS.serviceAreasMax} areas`));
  }
  const out: ServiceArea[] = [];
  const seen = new Set<string>();
  for (const area of areas) {
    if (!SERVICE_AREA_KINDS.includes(area.kind))
      return err(invalid('serviceAreas', 'unknown kind'));
    const value = area.value.trim().replace(/\s+/g, ' ');
    if (area.kind === 'pincode' && !PINCODE_PATTERN.test(value)) {
      return err(invalid('serviceAreas', `${value} is not a six-digit PIN code`));
    }
    if (
      area.kind === 'city' &&
      (value.length === 0 || value.length > MARKETPLACE_LIMITS.cityNameMax)
    ) {
      return err(invalid('serviceAreas', 'city names are 1 to 80 characters'));
    }
    const key = `${area.kind}:${value.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ kind: area.kind, value });
    }
  }
  return ok(out);
}

export function validateDelivery(delivery: DeliveryOptions): Result<DeliveryOptions, DomainError> {
  const amounts = [delivery.deliveryFee, delivery.minimumOrder, delivery.freeDeliveryAbove].filter(
    (m): m is Money => m !== null,
  );
  const currency = delivery.deliveryFee.currency.code;
  if (amounts.some((m) => m.isNegative())) {
    return err(invalid('delivery', 'amounts cannot be negative'));
  }
  if (amounts.some((m) => m.currency.code !== currency)) {
    return err(invalid('delivery', 'amounts must share one currency'));
  }
  if (!delivery.pickup && !delivery.homeDelivery) {
    return err(invalid('delivery', 'offer pickup, home delivery or both'));
  }
  const minutes = delivery.estimatedMinutes;
  if (
    minutes !== null &&
    (!Number.isInteger(minutes) || minutes < 1 || minutes > MARKETPLACE_LIMITS.estimatedMinutesMax)
  ) {
    return err(invalid('delivery.estimatedMinutes', 'must be 1 to 1440 minutes'));
  }
  return ok(delivery);
}

export function validateSeo(seo: SeoSettings): Result<SeoSettings, DomainError> {
  const title = optionalText('seo.title', seo.title, MARKETPLACE_LIMITS.seoTitleMax);
  if (!title.ok) return title;
  const description = optionalText(
    'seo.description',
    seo.description,
    MARKETPLACE_LIMITS.seoDescriptionMax,
  );
  if (!description.ok) return description;
  const keywords = [
    ...new Set(seo.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length > 0)),
  ];
  if (keywords.length > MARKETPLACE_LIMITS.seoKeywordsMax) {
    return err(invalid('seo.keywords', `at most ${MARKETPLACE_LIMITS.seoKeywordsMax} keywords`));
  }
  if (keywords.some((k) => k.length > MARKETPLACE_LIMITS.seoKeywordMax)) {
    return err(
      invalid(
        'seo.keywords',
        `keywords are at most ${MARKETPLACE_LIMITS.seoKeywordMax} characters`,
      ),
    );
  }
  const image =
    seo.ogImageFileId === null
      ? ok([])
      : uniqueIds<FileId>('seo.ogImageFileId', [seo.ogImageFileId], 1);
  if (!image.ok) return image;
  return ok({
    title: title.value,
    description: description.value,
    keywords,
    ogImageFileId: image.value[0] ?? null,
  });
}
