import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { settleGstLiability, type Settlement, type SettlementHeads } from './gst-set-off';

type HeadAmounts = Partial<Record<'igst' | 'cgst' | 'sgst' | 'cess', bigint>>;

const heads = (amounts: HeadAmounts = {}): SettlementHeads => ({
  igst: Money.of(amounts.igst ?? 0n, 'INR'),
  cgst: Money.of(amounts.cgst ?? 0n, 'INR'),
  sgst: Money.of(amounts.sgst ?? 0n, 'INR'),
  cess: Money.of(amounts.cess ?? 0n, 'INR'),
});

function settle(outward: HeadAmounts, itc: HeadAmounts, reverseCharge: HeadAmounts = {}) {
  return settleGstLiability({
    outward: heads(outward),
    reverseCharge: heads(reverseCharge),
    itc: heads(itc),
  });
}

const cash = (s: Settlement) => ({
  igst: s.igst.netPayable.amount,
  cgst: s.cgst.netPayable.amount,
  sgst: s.sgst.netPayable.amount,
  cess: s.cess.netPayable.amount,
});
const left = (s: Settlement) => ({
  igst: s.igst.carriedForward.amount,
  cgst: s.cgst.carriedForward.amount,
  sgst: s.sgst.carriedForward.amount,
  cess: s.cess.carriedForward.amount,
});
const NONE = { igst: 0n, cgst: 0n, sgst: 0n, cess: 0n };

describe('settleGstLiability: the statutory order', () => {
  it('uses IGST credit against CGST and SGST once IGST is paid', () => {
    const s = settle({ igst: 300n, cgst: 900n, sgst: 900n }, { igst: 2_300n });
    expect(cash(s)).toEqual(NONE);
    expect(left(s)).toEqual({ ...NONE, igst: 200n });
    expect(s.cgst).toMatchObject({ output: Money.of(900, 'INR'), itc: Money.of(0, 'INR') });
  });

  it('spends IGST credit first where a head has no credit of its own', () => {
    // CGST is covered by its own credit, so the IGST credit goes to SGST and nothing is paid in cash.
    const s = settle({ cgst: 100n, sgst: 100n }, { igst: 100n, cgst: 100n });
    expect(cash(s)).toEqual(NONE);
    expect(left(s)).toEqual(NONE);
  });

  it('exhausts IGST credit before CGST or SGST credit is touched', () => {
    const s = settle({ cgst: 100n, sgst: 100n }, { igst: 500n, cgst: 100n, sgst: 100n });
    expect(cash(s)).toEqual(NONE);
    expect(left(s)).toEqual({ ...NONE, igst: 300n, cgst: 100n, sgst: 100n });
  });

  it('never pays SGST with CGST credit or the reverse', () => {
    const s = settle({ cgst: 400n, sgst: 500n }, { cgst: 500n, sgst: 400n });
    expect(cash(s)).toEqual({ ...NONE, sgst: 100n });
    expect(left(s)).toEqual({ ...NONE, cgst: 100n });
  });

  it('pays IGST with CGST and SGST credit after the IGST credit runs out', () => {
    const s = settle({ igst: 1_000n }, { igst: 200n, cgst: 300n, sgst: 400n });
    expect(cash(s)).toEqual({ ...NONE, igst: 100n });
    expect(left(s)).toEqual(NONE);
  });

  it('keeps the order even when another order would save cash', () => {
    // IGST credit must pay IGST first; the SGST credit cannot pay CGST, so CGST is paid in cash.
    const s = settle({ igst: 100n, cgst: 100n }, { igst: 100n, sgst: 100n });
    expect(cash(s)).toEqual({ ...NONE, cgst: 100n });
    expect(left(s)).toEqual({ ...NONE, sgst: 100n });
  });

  it('keeps cess apart: cess credit pays cess only and nothing else pays cess', () => {
    const cessDue = settle({ cess: 300n }, { igst: 500n, cgst: 50n });
    expect(cash(cessDue)).toEqual({ ...NONE, cess: 300n });
    expect(left(cessDue)).toEqual({ ...NONE, igst: 500n, cgst: 50n });
    const cessCredit = settle({ igst: 100n, cess: 40n }, { cess: 500n });
    expect(cash(cessCredit)).toEqual({ ...NONE, igst: 100n });
    expect(left(cessCredit)).toEqual({ ...NONE, cess: 460n });
  });

  it('pays reverse-charge tax in cash and carries its credit forward', () => {
    const s = settle({}, { igst: 3_600n }, { igst: 3_600n });
    expect(s.igst).toMatchObject({
      output: Money.of(3_600, 'INR'),
      itc: Money.of(3_600, 'INR'),
      netPayable: Money.of(3_600, 'INR'),
      carriedForward: Money.of(3_600, 'INR'),
    });
    // With outward tax due, the reverse-charge credit pays it; the reverse-charge tax itself stays cash.
    const mixed = settle({ cgst: 1_000n, sgst: 1_000n }, { igst: 3_600n }, { igst: 3_600n });
    expect(cash(mixed)).toEqual({ ...NONE, igst: 3_600n });
    expect(left(mixed)).toEqual({ ...NONE, igst: 1_600n });
  });

  it('treats a negative head as nothing due and never as credit', () => {
    const s = settle({ cgst: -100n, sgst: 300n }, { cgst: 50n });
    expect(s.cgst).toMatchObject({
      output: Money.of(-100, 'INR'),
      netPayable: Money.of(0, 'INR'),
      carriedForward: Money.of(50, 'INR'),
    });
    expect(s.sgst.netPayable.amount).toBe(300n);
    const negativeCredit = settle({ igst: 100n }, { igst: -40n });
    expect(cash(negativeCredit)).toEqual({ ...NONE, igst: 100n });
    expect(left(negativeCredit)).toEqual(NONE);
  });
});

const pos = (n: bigint) => (n > 0n ? n : 0n);
const minOf = (a: bigint, b: bigint) => (a < b ? a : b);

/**
 * Independent reference: the only free choice the law leaves is how the IGST credit left after IGST is
 * split between CGST and SGST (it must be used as far as they go). Try every split, apply the fixed
 * rest of the order, and return the least cash.
 */
function leastStatutoryCash(out: HeadAmounts, itc: HeadAmounts, rcm: HeadAmounts): bigint {
  const L = { i: pos(out.igst ?? 0n), c: pos(out.cgst ?? 0n), s: pos(out.sgst ?? 0n) };
  const C = { i: pos(itc.igst ?? 0n), c: pos(itc.cgst ?? 0n), s: pos(itc.sgst ?? 0n) };
  const igstOnIgst = minOf(C.i, L.i);
  const restIgst = C.i - igstOnIgst;
  const dueIgst = L.i - igstOnIgst;
  const spread = minOf(restIgst, L.c + L.s);
  let best: bigint | null = null;
  for (let x = pos(spread - L.s); x <= minOf(spread, L.c); x += 1n) {
    const dueC = L.c - x;
    const dueS = L.s - (spread - x);
    const cOnC = minOf(C.c, dueC);
    const sOnS = minOf(C.s, dueS);
    const towardsIgst = C.c - cOnC + (C.s - sOnS);
    const cashNow = dueC - cOnC + (dueS - sOnS) + pos(dueIgst - towardsIgst);
    if (best === null || cashNow < best) best = cashNow;
  }
  const cessCash = pos(pos(out.cess ?? 0n) - pos(itc.cess ?? 0n));
  const reverseCash =
    pos(rcm.igst ?? 0n) + pos(rcm.cgst ?? 0n) + pos(rcm.sgst ?? 0n) + pos(rcm.cess ?? 0n);
  return (best ?? 0n) + cessCash + reverseCash;
}

const amount = (min: bigint, max: bigint) => fc.bigInt({ min, max });
const arbHeads = (min: bigint, max: bigint) =>
  fc.record({
    igst: amount(min, max),
    cgst: amount(min, max),
    sgst: amount(min, max),
    cess: amount(min, max),
  });

describe('settleGstLiability: properties', () => {
  const arbCase = fc.record({
    outward: arbHeads(-40n, 120n),
    itc: arbHeads(-10n, 120n),
    rcm: arbHeads(0n, 40n),
  });

  it('pays the least cash the statutory order allows and never goes negative', () => {
    fc.assert(
      fc.property(arbCase, ({ outward, itc, rcm }) => {
        const s = settle(outward, itc, rcm);
        const paid = cash(s);
        const kept = left(s);
        for (const head of ['igst', 'cgst', 'sgst', 'cess'] as const) {
          expect(paid[head] >= pos(rcm[head])).toBe(true);
          expect(kept[head] >= 0n && kept[head] <= pos(itc[head])).toBe(true);
          expect(s[head].output.amount).toBe(outward[head] + rcm[head]);
        }
        const total = paid.igst + paid.cgst + paid.sgst + paid.cess;
        expect(total).toBe(leastStatutoryCash(outward, itc, rcm));
      }),
      { numRuns: 400 },
    );
  });

  it('balances: credit used equals liability paid by credit, and cess stays apart', () => {
    fc.assert(
      fc.property(arbCase, ({ outward, itc, rcm }) => {
        const s = settle(outward, itc, rcm);
        const paid = cash(s);
        const kept = left(s);
        const heads4 = ['igst', 'cgst', 'sgst', 'cess'] as const;
        const settledByCredit = heads4.reduce(
          (acc, h) => acc + pos(outward[h]) + pos(rcm[h]) - paid[h],
          0n,
        );
        const creditUsed = heads4.reduce((acc, h) => acc + pos(itc[h]) - kept[h], 0n);
        expect(settledByCredit).toBe(creditUsed);
        expect(paid.cess).toBe(pos(rcm.cess) + pos(pos(outward.cess) - pos(itc.cess)));
        expect(kept.cess).toBe(pos(pos(itc.cess) - pos(outward.cess)));
      }),
      { numRuns: 400 },
    );
  });

  it('touches CGST or SGST credit only once the IGST credit is spent', () => {
    fc.assert(
      fc.property(arbCase, ({ outward, itc, rcm }) => {
        const s = settle(outward, itc, rcm);
        if (s.igst.carriedForward.isPositive()) {
          expect(s.cgst.carriedForward.amount).toBe(pos(itc.cgst));
          expect(s.sgst.carriedForward.amount).toBe(pos(itc.sgst));
          for (const head of ['igst', 'cgst', 'sgst'] as const) {
            expect(s[head].netPayable.amount).toBe(pos(rcm[head]));
          }
        }
      }),
      { numRuns: 400 },
    );
  });
});
