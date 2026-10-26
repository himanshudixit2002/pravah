import {
  CommonErrors,
  Money,
  err,
  normalizePageRequest,
  ok,
  type DomainError,
  type PageRequest,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type MoneyDto } from '../contracts/common';
import { type DirectoryFiltersInputSchema } from '../contracts/directory';
import { type UpdateStorefrontInputSchema } from '../contracts/storefront';
import { expandCategory, type CategoryNode } from '../domain/category-taxonomy';
import { NO_FILTERS, type DirectoryFilters } from '../domain/directory-query';
import { type StorefrontPatch } from '../domain/storefront';
import { type DeliveryOptions } from '../domain/storefront-settings';
import { type FileId } from '../domain/types';

export function moneyFromDto(dto: MoneyDto, field: string): Result<Money, DomainError> {
  try {
    return ok(Money.of(dto.amount, dto.currency));
  } catch {
    return err(CommonErrors.ValidationFailed({ field, reason: 'unknown currency or amount' }));
  }
}

type DeliveryInput = z.output<typeof UpdateStorefrontInputSchema>['delivery'];

function deliveryFromInput(
  input: NonNullable<DeliveryInput>,
): Result<DeliveryOptions, DomainError> {
  const fee = moneyFromDto(input.deliveryFee, 'delivery.deliveryFee');
  if (!fee.ok) return fee;
  const minimum = moneyFromDto(input.minimumOrder, 'delivery.minimumOrder');
  if (!minimum.ok) return minimum;
  const free =
    input.freeDeliveryAbove === null
      ? ok(null)
      : moneyFromDto(input.freeDeliveryAbove, 'delivery.freeDeliveryAbove');
  if (!free.ok) return free;
  return ok({
    pickup: input.pickup,
    homeDelivery: input.homeDelivery,
    deliveryFee: fee.value,
    minimumOrder: minimum.value,
    freeDeliveryAbove: free.value,
    estimatedMinutes: input.estimatedMinutes,
  });
}

/** Contract output → domain patch; money travels as minor-unit strings and becomes `Money`. */
export function storefrontPatchFromInput(
  input: Omit<z.output<typeof UpdateStorefrontInputSchema>, 'expectedVersion'>,
): Result<StorefrontPatch, DomainError> {
  const delivery = input.delivery === undefined ? ok(undefined) : deliveryFromInput(input.delivery);
  if (!delivery.ok) return delivery;
  return ok({
    themePreset: input.themePreset,
    hero:
      input.hero === undefined
        ? undefined
        : { ...input.hero, imageFileId: (input.hero.imageFileId as FileId | null) ?? null },
    story: input.story,
    galleryFileIds: input.galleryFileIds as FileId[] | undefined,
    social: input.social,
    contact: input.contact,
    hours: input.hours,
    holidays: input.holidays,
    serviceAreas: input.serviceAreas,
    delivery: delivery.value,
    orderingMode: input.orderingMode,
    isPublished: input.isPublished,
    seo:
      input.seo === undefined
        ? undefined
        : { ...input.seo, ogImageFileId: (input.seo.ogImageFileId as FileId | null) ?? null },
  });
}

/** Contract filters → domain filters; the category expands to its descendants. */
export function filtersFromInput(
  input: z.output<typeof DirectoryFiltersInputSchema>,
  taxonomy: readonly CategoryNode[],
): Result<DirectoryFilters, DomainError> {
  const hasLat = input.latitude !== undefined;
  const hasLng = input.longitude !== undefined;
  if (hasLat !== hasLng) {
    return err(
      CommonErrors.ValidationFailed({
        field: 'location',
        reason: 'latitude and longitude go together',
      }),
    );
  }
  if (input.radiusKm !== undefined && !hasLat) {
    return err(CommonErrors.ValidationFailed({ field: 'radiusKm', reason: 'needs a location' }));
  }
  return ok({
    ...NO_FILTERS,
    categories: input.category === undefined ? [] : expandCategory(taxonomy, input.category),
    near:
      input.latitude !== undefined && input.longitude !== undefined
        ? {
            point: { latitude: input.latitude, longitude: input.longitude },
            radiusKm: input.radiusKm ?? null,
          }
        : null,
    city: input.city ?? null,
    openNow: input.openNow ?? false,
    verified: input.verified ?? false,
    hasOffers: input.hasOffers ?? false,
    minRating: input.minRating ?? null,
  });
}

export function pageFromInput(
  input: { limit?: number | undefined; cursor?: string | undefined },
  fallback = 20,
): PageRequest {
  return normalizePageRequest({ limit: input.limit ?? fallback, cursor: input.cursor });
}
