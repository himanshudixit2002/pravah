import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DeliveryAddress } from '../domain/address';
import {
  type OrderSettingsRepository,
  type ServiceAreaChecker,
  type StorefrontOrderingSource,
} from '../domain/ports';
import { checkServiceArea, type ServiceAreaVerdict } from '../domain/service-area';
import { radiusFrom } from '../domain/storefront';

/**
 * The default `ServiceAreaChecker`: the storefront's PIN code / city list plus the delivery radius
 * from the order settings around the storefront's location (`orders_place` applies the same rule).
 * A business without a storefront delivers nowhere.
 */
export class StorefrontServiceAreaChecker implements ServiceAreaChecker {
  constructor(
    private readonly storefronts: StorefrontOrderingSource,
    private readonly settings: OrderSettingsRepository,
  ) {}

  async check(
    organizationId: OrganizationId,
    address: Pick<DeliveryAddress, 'pincode' | 'city' | 'latitude' | 'longitude'>,
  ): AsyncResult<ServiceAreaVerdict> {
    const storefront = await this.storefronts.get(organizationId);
    if (!storefront.ok) return storefront;
    if (storefront.value === null) return ok({ served: false, reason: 'not_listed' });
    const settings = await this.settings.get(organizationId);
    if (!settings.ok) return settings;
    return ok(
      checkServiceArea(
        storefront.value.serviceAreas,
        radiusFrom(storefront.value, settings.value.deliveryRadiusKm),
        address,
      ),
    );
  }
}
