import { ok, type AsyncResult } from '@pravah/kernel';
import { type CourierDetails } from '../../domain/fulfilment';
import { type CourierDispatchRequest, type CourierPort } from '../../domain/ports';

/** Public tracking pages of couriers Indian shops use most; `{n}` is the tracking number. */
export const KNOWN_COURIER_TRACKING: Readonly<Record<string, string>> = {
  'india post':
    'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignment={n}',
  delhivery: 'https://www.delhivery.com/track/package/{n}',
  'blue dart': 'https://www.bluedart.com/tracking?trackFor=0&trackNo={n}',
  dtdc: 'https://www.dtdc.in/tracking.asp?cnno={n}',
  'ecom express': 'https://ecomexpress.in/tracking/?awb_field={n}',
  xpressbees: 'https://www.xpressbees.com/shipment/tracking?awbNo={n}',
  shadowfax: 'https://tracker.shadowfax.in/#/track/{n}',
};

/** The tracking link of a known courier, or null. */
export function trackingUrlFor(courierName: string, trackingNumber: string): string | null {
  const template = KNOWN_COURIER_TRACKING[courierName.trim().toLowerCase()];
  return template === undefined
    ? null
    : template.replace('{n}', encodeURIComponent(trackingNumber));
}

/**
 * `CourierPort` without an integration: the business books the courier itself and types the airway
 * bill; we keep it and fill the tracking link for known couriers when none was given.
 * TODO(later-courier-integrations): booking, label and tracking-webhook adapters per courier API.
 */
export class ManualCourier implements CourierPort {
  readonly dispatched: CourierDispatchRequest[] = [];

  dispatch(request: CourierDispatchRequest): AsyncResult<CourierDetails> {
    this.dispatched.push(request);
    return Promise.resolve(
      ok({
        courierName: request.courierName,
        trackingNumber: request.trackingNumber,
        trackingUrl:
          request.trackingUrl ?? trackingUrlFor(request.courierName, request.trackingNumber),
      }),
    );
  }
}
