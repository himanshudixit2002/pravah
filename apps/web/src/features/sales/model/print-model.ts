import { type MoneyJson } from '@pravah/kernel';
import {
  type BreakupRowView,
  type CustomerSnapshotView,
  type InvoiceStatus,
  type QuantityView,
} from './types';

/**
 * Everything the branded print view and the PDF need, display-ready. Mirrors the sales module's
 * `InvoicePrintModel` (the module owns the GST facts so every renderer prints the same document).
 */
export interface InvoicePrintView {
  readonly title: 'Tax Invoice' | 'Bill of Supply' | 'Proforma Invoice';
  readonly status: InvoiceStatus;
  readonly copyLabel: string;
  readonly seller: {
    readonly legalName: string;
    readonly displayName: string;
    readonly gstin: string | null;
    readonly pan: string | null;
    readonly stateCode: string | null;
    readonly address: Readonly<Record<string, unknown>>;
    readonly phone: string | null;
    readonly email: string | null;
    readonly logoFileId: string | null;
    readonly brandColor: string | null;
    readonly branchName: string | null;
    readonly signatureFileId: string | null;
  };
  readonly buyer: CustomerSnapshotView | null;
  readonly invoice: {
    readonly id: string;
    readonly number: string | null;
    readonly issueDate: string | null;
    readonly dueDate: string | null;
    readonly placeOfSupply: string;
    readonly placeOfSupplyName: string;
    readonly reverseCharge: boolean;
    readonly paymentTermsDays: number | null;
  };
  readonly lines: readonly {
    readonly lineNo: number;
    readonly description: string;
    readonly hsnSac: string | null;
    readonly quantity: QuantityView;
    readonly quantityText: string;
    readonly unitPrice: MoneyJson;
    readonly unitPriceText: string;
    readonly discountText: string;
    readonly taxableText: string;
    readonly taxRateText: string;
    readonly taxText: string;
    readonly totalText: string;
  }[];
  readonly taxBreakup: readonly (BreakupRowView & {
    readonly taxableText: string;
    readonly taxText: string;
  })[];
  readonly totals: readonly { readonly label: string; readonly amount: MoneyJson; readonly text: string }[];
  readonly grandTotal: MoneyJson;
  readonly grandTotalText: string;
  readonly amountInWords: string;
  readonly payments: {
    readonly paidText: string;
    readonly outstandingText: string;
    readonly outstanding: MoneyJson;
  };
  readonly qr: { readonly token: string; readonly link: string } | null;
  readonly upiIntent: string | null;
  readonly notes: string | null;
  readonly terms: string | null;
  readonly footerNote: string | null;
  readonly reverseChargeNote: string | null;
}

/** The address object of the seller as printable lines (keys the organization module stores). */
export function addressLines(address: Readonly<Record<string, unknown>>): string[] {
  const text = (key: string): string | null => {
    const value = address[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  };
  const cityLine = [text('city'), text('state'), text('pincode') ?? text('postalCode')]
    .filter((part): part is string => part !== null)
    .join(', ');
  return [text('line1'), text('line2'), cityLine === '' ? null : cityLine].filter(
    (line): line is string => line !== null,
  );
}
