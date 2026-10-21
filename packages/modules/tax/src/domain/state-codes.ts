/**
 * GST state codes (the first two digits of a GSTIN). '96' is used for foreign countries on export
 * invoices and '97' for "Other Territory". Codes are data so a new union territory is one line here.
 */
export const INDIAN_STATE_CODES: Readonly<Record<string, string>> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

/** Place of supply code for exports (outside India). */
export const FOREIGN_COUNTRY_CODE = '96';
export const OTHER_TERRITORY_CODE = '97';

export function isIndianStateCode(value: unknown): value is string {
  return (
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(INDIAN_STATE_CODES, value)
  );
}

/** A valid place-of-supply code: an Indian state or union territory, other territory, or abroad. */
export function isPlaceOfSupplyCode(value: unknown): value is string {
  return isIndianStateCode(value) || value === FOREIGN_COUNTRY_CODE;
}

export function stateName(code: string): string | null {
  return INDIAN_STATE_CODES[code] ?? null;
}

export function isExportPlaceOfSupply(placeOfSupplyStateCode: string): boolean {
  return placeOfSupplyStateCode === FOREIGN_COUNTRY_CODE;
}

/** Intra-state when the supplier's state and the place of supply match; everything else is IGST. */
export function isInterStateSupply(
  supplierStateCode: string,
  placeOfSupplyStateCode: string,
): boolean {
  return supplierStateCode !== placeOfSupplyStateCode;
}
