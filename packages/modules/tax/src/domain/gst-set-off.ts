import { Money } from '@pravah/kernel';

/** An amount per GST head: the shape GSTR-3B settles. */
export interface SettlementHeads {
  readonly igst: Money;
  readonly cgst: Money;
  readonly sgst: Money;
  readonly cess: Money;
}

export interface SettlementInput {
  /**
   * Output tax on outward supplies (tables 3.1(a) and 3.1(b)), net of credit and debit notes. A head is
   * negative when credit notes exceed supplies.
   */
  readonly outward: SettlementHeads;
  /** Tax owed as the recipient of reverse-charge supplies (table 3.1(d)). */
  readonly reverseCharge: SettlementHeads;
  /** Input tax credit of the period (table 4(C)), reverse-charge credit included. */
  readonly itc: SettlementHeads;
}

export interface HeadSettlement {
  /** The head's liability: outward tax plus reverse-charge tax; negative when credit notes exceed both. */
  readonly output: Money;
  /** Input tax credit available in this head. */
  readonly itc: Money;
  /** Cash payable in this head: the reverse-charge tax plus the outward tax no credit could pay. */
  readonly netPayable: Money;
  /** This head's credit left after set-off, carried forward to the next period. */
  readonly carriedForward: Money;
}

export interface Settlement {
  readonly igst: HeadSettlement;
  readonly cgst: HeadSettlement;
  readonly sgst: HeadSettlement;
  readonly cess: HeadSettlement;
}

type Head = keyof SettlementHeads;

const positive = (m: Money): bigint => (m.amount > 0n ? m.amount : 0n);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const shortfall = (due: bigint, credit: bigint): bigint => (due > credit ? due - credit : 0n);

/**
 * GSTR-3B set-off in the order the CGST Act prescribes:
 * - tax payable under reverse charge is paid in cash: the credit ledger pays "output tax" only, which
 *   excludes it (sections 2(82) and 49(4));
 * - IGST credit goes first, and fully, against IGST and then against CGST and SGST (section 49(5)(a),
 *   section 49A, rule 88A). Where the law leaves the CGST/SGST split open, it covers first what each
 *   head's own credit cannot, which minimises cash;
 * - then CGST credit against CGST and then IGST, SGST credit against SGST and then IGST; CGST credit
 *   never pays SGST nor the reverse (section 49(5)(b), (c), (e), (f));
 * - cess credit pays cess only (section 11(2) of the GST (Compensation to States) Act).
 * A negative head (credit notes exceeding supplies) owes nothing this period and is not credit either.
 */
export function settleGstLiability(input: SettlementInput): Settlement {
  const due = {
    igst: positive(input.outward.igst),
    cgst: positive(input.outward.cgst),
    sgst: positive(input.outward.sgst),
    cess: positive(input.outward.cess),
  };
  const credit = {
    igst: positive(input.itc.igst),
    cgst: positive(input.itc.cgst),
    sgst: positive(input.itc.sgst),
    cess: positive(input.itc.cess),
  };
  const use = (from: Head, against: Head, cap: bigint = due[against]): void => {
    const amount = min(credit[from], min(cap, due[against]));
    credit[from] -= amount;
    due[against] -= amount;
  };
  use('igst', 'igst');
  use('igst', 'cgst', shortfall(due.cgst, credit.cgst));
  use('igst', 'sgst', shortfall(due.sgst, credit.sgst));
  use('igst', 'cgst');
  use('igst', 'sgst');
  use('cgst', 'cgst');
  use('cgst', 'igst');
  use('sgst', 'sgst');
  use('sgst', 'igst');
  use('cess', 'cess');
  const settle = (head: Head): HeadSettlement => {
    const currency = input.outward[head].currency;
    return {
      output: input.outward[head].add(input.reverseCharge[head]),
      itc: input.itc[head],
      netPayable: Money.of(due[head] + positive(input.reverseCharge[head]), currency),
      carriedForward: Money.of(credit[head], currency),
    };
  };
  return { igst: settle('igst'), cgst: settle('cgst'), sgst: settle('sgst'), cess: settle('cess') };
}
