import { type MoneyJson, type UnitCode } from '@pravah/kernel';

/**
 * A sellable variant as the invoice editor and the POS need it: the catalog's frozen snapshot
 * (price, HSN/SAC, GST rate, inclusive pricing, unit), so a picked product fills its line at once.
 */
export interface ProductOption {
  readonly productId: string;
  readonly variantId: string;
  readonly type: 'product' | 'service';
  readonly name: string;
  readonly variantName: string | null;
  readonly displayName: string;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  readonly unitPrice: MoneyJson;
  readonly mrp: MoneyJson | null;
  readonly priceIncludesTax: boolean;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly categoryId: string | null;
}
