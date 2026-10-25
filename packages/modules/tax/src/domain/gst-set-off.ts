import { Money } from '@pravah/kernel';

/** The four heads GSTR-3B settles. */
export interface SettlementHeads {
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
}

export interface HeadSettlement {
  /** Output liability of the period; negative when credit notes exceed supplies. */
  readonly output: Money;
  /** Input tax credit available in this head. */
  readonly itc: Money;
  /** Cash still payable in this head after every permitted set-off. */
  readonly netPayable: Money;
  /** This head's credit left over after set-off. */
  readonly carriedForward: Money;
}

export interface Settlement {
  readonly igst: HeadSettlement;
  readonly cgst: HeadSettlement;
  readonly sgst: HeadSettlement;
  readonly cess: HeadSettlement;
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const floor0 = (m: Money) => (m.amount > 0n ? m.amount : 0n);

/**
 * Utilises input tax credit in the order the CGST Act prescribes (section 49(5), rule 88A): IGST credit
 * first against IGST and then against CGST and SGST, and only once it is exhausted CGST credit against
 * CGST then IGST, and SGST credit against SGST then IGST. CGST credit never pays SGST or the reverse;
 * cess credit pays cess only. Where the law leaves a choice (how IGST credit splits between CGST and
 * SGST) it goes first where a head's own credit falls short, which minimises cash. A negative output
 * (credit notes exceeding supplies) is no liability this period and is not credit either.
 */
export function settleGstLiability(output: SettlementHeads, itc: SettlementHeads): Settlement {
  const liability = {
    igst: floor0(output.igst),
    cgst: floor0(output.cgst),
    sgst: floor0(output.sgst),
    cess: floor0(output.cess),
  };
  const credit = {
    igst: floor0(itc.igst),
    cgst: floor0(itc.cgst),
    sgst: floor0(itc.sgst),
    cess: floor0(itc.cess),
  };
  type Head = keyof typeof liability;
  const use = (from: Head, against: Head, cap: bigint = liability[against]) => {
    const amount = min(credit[from], min(cap, liability[against]));
    credit[from] -= amount;
    liability[against] -= amount;
  };
  use('igst', 'igst');
  use('igst', 'cgst', liability.cgst > credit.cgst ? liability.cgst - credit.cgst : 0n);
  use('igst', 'sgst', liability.sgst > credit.sgst ? liability.sgst - credit.sgst : 0n);
  use('igst', 'cgst');
  use('igst', 'sgst');
  use('cgst', 'cgst');
  use('cgst', 'igst');
  use('sgst', 'sgst');
  use('sgst', 'igst');
  use('cess', 'cess');
  const head = (h: Head): HeadSettlement => ({
    output: output[h],
    itc: itc[h],
    netPayable: Money.of(liability[h], output[h].currency),
    carriedForward: Money.of(credit[h], output[h].currency),
  });
  return { igst: head('igst'), cgst: head('cgst'), sgst: head('sgst'), cess: head('cess') };
}
