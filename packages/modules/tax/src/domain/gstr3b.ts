import { Money } from '@pravah/kernel';
import { isReversed, type GstLedgerEntry } from './gst-ledger';
import { addHeads, subtractHeads, sumHeads, taxOf, zeroHeads, type TaxHeads } from './tax-heads';
import { type TaxPeriod } from './tax-period';

export interface Gstr3bOutward {
  /** 3.1(a): taxable supplies other than zero rated, nil rated and exempted. */
  readonly taxable: TaxHeads;
  /** 3.1(b): zero rated (exports). */
  readonly zeroRated: TaxHeads;
  /** 3.1(c): nil rated and exempted (taxable value only). */
  readonly nilExempt: TaxHeads;
  /** 3.1(d): inward supplies liable to reverse charge, payable by this business. */
  readonly inwardReverseCharge: TaxHeads;
  /** 3.1(e): non-GST outward supplies; not distinguishable from exempt in the events, so zero. */
  readonly nonGst: TaxHeads;
}

export interface Gstr3bItc {
  /** 4(A)(3): inward supplies liable to reverse charge. */
  readonly inwardReverseCharge: TaxHeads;
  /** 4(A)(5): all other ITC. */
  readonly allOther: TaxHeads;
  /** 4(B): reversals; nothing reverses automatically yet. */
  readonly reversed: TaxHeads;
  readonly net: TaxHeads;
}

export interface Gstr3bHeadPayable {
  readonly output: Money;
  readonly itc: Money;
  /** Output minus ITC within the head, floored at zero. */
  readonly netPayable: Money;
  /** ITC left over within the head after set-off. */
  readonly carriedForward: Money;
}

export interface Gstr3bPayable {
  readonly igst: Gstr3bHeadPayable;
  readonly cgst: Gstr3bHeadPayable;
  readonly sgst: Gstr3bHeadPayable;
  readonly cess: Gstr3bHeadPayable;
}

export interface Gstr3bSummary {
  readonly period: TaxPeriod;
  readonly outward: Gstr3bOutward;
  readonly itc: Gstr3bItc;
  /** Table 5: exempt, nil rated and non-GST inward supplies (taxable value). */
  readonly exemptInward: Money;
  readonly payable: Gstr3bPayable;
  readonly counts: {
    readonly invoices: number;
    readonly creditNotes: number;
    readonly vendorBills: number;
  };
}

function signed(entry: GstLedgerEntry, heads: TaxHeads, into: TaxHeads): TaxHeads {
  return entry.documentType === 'credit_note' ? subtractHeads(into, heads) : addHeads(into, heads);
}

function headPayable(output: Money, itc: Money): Gstr3bHeadPayable {
  const net = output.subtract(itc);
  const zero = Money.zero(output.currency);
  return {
    output,
    itc,
    netPayable: net.isNegative() ? zero : net,
    carriedForward: net.isNegative() ? net.negate() : zero,
  };
}

/**
 * GSTR-3B for one period. Outward supplies come from invoices net of credit notes; ITC from vendor
 * bills. Set-off is per head without cross-utilisation (IGST credit against CGST/SGST is a filing-time
 * choice the accountant makes); reverse-charge liability is shown as output and, in the same period, as ITC.
 */
export function buildGstr3bSummary(
  period: TaxPeriod,
  entries: readonly GstLedgerEntry[],
): Gstr3bSummary {
  const scoped = entries.filter((e) => e.period.equals(period) && !isReversed(e));
  const currency = scoped[0]?.total.currency.code ?? 'INR';
  const zero = zeroHeads(currency);
  let taxable = zero;
  let zeroRated = zero;
  let nilExempt = zero;
  let inwardRcm = zero;
  let itcOther = zero;
  let exemptInward = Money.zero(currency);
  let invoices = 0;
  let creditNotes = 0;
  let vendorBills = 0;
  for (const entry of scoped) {
    const taxableHeads = sumHeads(entry.rateBuckets, currency, 'taxable');
    const untaxedValue = sumHeads(entry.rateBuckets, currency, 'nil').taxable.add(
      sumHeads(entry.rateBuckets, currency, 'exempt').taxable,
    );
    if (entry.documentType === 'vendor_bill') {
      vendorBills += 1;
      if (entry.reverseCharge) inwardRcm = addHeads(inwardRcm, taxableHeads);
      else itcOther = addHeads(itcOther, taxableHeads);
      exemptInward = exemptInward.add(untaxedValue);
      continue;
    }
    if (entry.documentType === 'invoice') invoices += 1;
    if (entry.documentType === 'credit_note') creditNotes += 1;
    // Under reverse charge the recipient pays, so the supplier reports the value but no tax.
    const outwardHeads = entry.reverseCharge
      ? { ...zero, taxable: taxableHeads.taxable }
      : taxableHeads;
    if (entry.supplyCategory === 'export') zeroRated = signed(entry, outwardHeads, zeroRated);
    else taxable = signed(entry, outwardHeads, taxable);
    nilExempt = signed(entry, { ...zero, taxable: untaxedValue }, nilExempt);
  }
  const itcNet = addHeads(inwardRcm, itcOther);
  const output = addHeads(addHeads(taxable, zeroRated), inwardRcm);
  return {
    period,
    outward: { taxable, zeroRated, nilExempt, inwardReverseCharge: inwardRcm, nonGst: zero },
    itc: { inwardReverseCharge: inwardRcm, allOther: itcOther, reversed: zero, net: itcNet },
    exemptInward,
    payable: {
      igst: headPayable(output.igst, itcNet.igst),
      cgst: headPayable(output.cgst, itcNet.cgst),
      sgst: headPayable(output.sgst, itcNet.sgst),
      cess: headPayable(output.cess, itcNet.cess),
    },
    counts: { invoices, creditNotes, vendorBills },
  };
}

/** Total tax across the heads of a table row. */
export { taxOf };
