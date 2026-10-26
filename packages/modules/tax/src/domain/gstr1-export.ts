import { type Money } from '@pravah/kernel';
import { type RateBucket } from './gst-ledger';
import { type Gstr1Document, type Gstr1Summary } from './gstr1';
import { toGstnDate } from './iso-date';
import { basisPointsToPercent } from './rates';

/**
 * GSTR-1 JSON as the GSTN offline tool (schema v2.x) imports it: sections B2B, B2CL, B2CS, EXP, CDNR,
 * CDNUR, NIL and HSN. Amounts are rupees with two decimals, rates are percents, dates are DD-MM-YYYY.
 *
 * TODO(later-gstn-format-verify): verify against the current GSTN offline tool before the first live
 * filing: the `version` string and `hash` placeholder, the `inv_typ` code for regular invoices ('R'),
 * `typ: 'OE'` for non-e-commerce B2CS rows, whether a B2CS row may be negative (credit notes above the
 * month's small B2C sales are netted into table 7), the `exp_typ` codes (WPAY/WOPAY), the CDNUR `typ`
 * codes (B2CL/EXPWP/EXPWOP), the UQC vocabulary, and whether table 12 (HSN) must be net of notes.
 */
export const GSTN_JSON_VERSION = 'GST3.2';
export const GSTN_HASH_PLACEHOLDER = 'hash';

export interface GstnItemDetail {
  readonly txval: number;
  readonly rt: number;
  readonly iamt?: number;
  readonly camt?: number;
  readonly samt?: number;
  readonly csamt: number;
}

export interface GstnItem {
  readonly num: number;
  readonly itm_det: GstnItemDetail;
}

export interface GstnInvoice {
  readonly inum: string;
  readonly idt: string;
  readonly val: number;
  readonly pos: string;
  readonly rchrg: 'Y' | 'N';
  readonly inv_typ: 'R';
  readonly itms: readonly GstnItem[];
}

export interface GstnNote {
  readonly ntty: 'C' | 'D';
  readonly nt_num: string;
  readonly nt_dt: string;
  readonly val: number;
  readonly pos: string;
  readonly rchrg: 'Y' | 'N';
  readonly inv_typ: 'R';
  readonly itms: readonly GstnItem[];
}

export interface GstnExportInvoice {
  readonly inum: string;
  readonly idt: string;
  readonly val: number;
  readonly sbpcode?: string;
  readonly sbnum?: string;
  readonly sbdt?: string;
  readonly itms: readonly GstnItemDetail[];
}

export interface Gstr1ExportJson {
  readonly gstin: string;
  readonly fp: string;
  readonly version: string;
  readonly hash: string;
  readonly b2b: readonly { ctin: string; inv: readonly GstnInvoice[] }[];
  readonly b2cl: readonly {
    pos: string;
    inv: readonly Omit<GstnInvoice, 'pos' | 'rchrg' | 'inv_typ'>[];
  }[];
  readonly b2cs: readonly {
    sply_ty: 'INTRA' | 'INTER';
    pos: string;
    typ: 'OE';
    txval: number;
    rt: number;
    iamt?: number;
    camt?: number;
    samt?: number;
    csamt: number;
  }[];
  readonly exp: readonly { exp_typ: 'WPAY' | 'WOPAY'; inv: readonly GstnExportInvoice[] }[];
  readonly cdnr: readonly { ctin: string; nt: readonly GstnNote[] }[];
  readonly cdnur: readonly {
    typ: 'B2CL' | 'EXPWP' | 'EXPWOP';
    ntty: 'C' | 'D';
    nt_num: string;
    nt_dt: string;
    val: number;
    pos: string;
    itms: readonly GstnItem[];
  }[];
  readonly nil: {
    inv: readonly { sply_ty: string; expt_amt: number; nil_amt: number; ngsup_amt: number }[];
  };
  readonly hsn: {
    data: readonly {
      num: number;
      hsn_sc: string;
      desc: string;
      uqc: string;
      qty: number;
      txval: number;
      rt: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }[];
  };
}

export interface Gstr1ExportOptions {
  readonly timeZone?: string | undefined;
}

function rupees(money: Money): number {
  return Number(money.toMajorString());
}

function percent(basisPoints: bigint): number {
  return Number(basisPointsToPercent(basisPoints));
}

function itemDetail(bucket: RateBucket, interState: boolean): GstnItemDetail {
  const base = {
    txval: rupees(bucket.taxable),
    rt: percent(bucket.rateBasisPoints),
    csamt: rupees(bucket.cess),
  };
  return interState
    ? { ...base, iamt: rupees(bucket.igst) }
    : { ...base, camt: rupees(bucket.cgst), samt: rupees(bucket.sgst) };
}

function isInterStateDocument(doc: Gstr1Document): boolean {
  return (
    doc.items.some((b) => b.igst.isPositive()) ||
    doc.supplyCategory === 'export' ||
    doc.supplyCategory === 'b2cl'
  );
}

function items(doc: Gstr1Document): GstnItem[] {
  const interState = isInterStateDocument(doc);
  return doc.items.map((bucket, i) => ({ num: i + 1, itm_det: itemDetail(bucket, interState) }));
}

function invoice(doc: Gstr1Document, timeZone?: string): GstnInvoice {
  return {
    inum: doc.documentNumber,
    idt: toGstnDate(doc.issuedAt, timeZone),
    val: rupees(doc.value),
    pos: doc.placeOfSupply ?? '',
    rchrg: doc.reverseCharge ? 'Y' : 'N',
    inv_typ: 'R',
    itms: items(doc),
  };
}

function note(doc: Gstr1Document, timeZone?: string): GstnNote {
  return {
    ntty: doc.documentType === 'debit_note' ? 'D' : 'C',
    nt_num: doc.documentNumber,
    nt_dt: toGstnDate(doc.issuedAt, timeZone),
    val: rupees(doc.value),
    pos: doc.placeOfSupply ?? '',
    rchrg: doc.reverseCharge ? 'Y' : 'N',
    inv_typ: 'R',
    itms: items(doc),
  };
}

/** Serialises a built summary; the caller supplies the filer's GSTIN because the ledger does not store it. */
export function exportGstr1Json(
  summary: Gstr1Summary,
  gstin: string,
  options: Gstr1ExportOptions = {},
): Gstr1ExportJson {
  const tz = options.timeZone;
  const withPayment = summary.exports.filter((d) => d.items.some((b) => b.igst.isPositive()));
  const withoutPayment = summary.exports.filter((d) => !d.items.some((b) => b.igst.isPositive()));
  const exportInvoice = (doc: Gstr1Document): GstnExportInvoice => ({
    inum: doc.documentNumber,
    idt: toGstnDate(doc.issuedAt, tz),
    val: rupees(doc.value),
    itms: doc.items.map((b) => itemDetail(b, true)),
  });
  return {
    gstin,
    fp: summary.period.toGstnCode(),
    version: GSTN_JSON_VERSION,
    hash: GSTN_HASH_PLACEHOLDER,
    b2b: summary.b2b.map((g) => ({ ctin: g.gstin, inv: g.documents.map((d) => invoice(d, tz)) })),
    b2cl: summary.b2cl.map((g) => ({
      pos: g.placeOfSupply,
      inv: g.documents.map((d) => {
        const { pos: _pos, rchrg: _rchrg, inv_typ: _type, ...rest } = invoice(d, tz);
        return rest;
      }),
    })),
    b2cs: summary.b2cs.map((row) => ({
      sply_ty: row.supplyType,
      pos: row.placeOfSupply,
      typ: 'OE',
      txval: rupees(row.taxable),
      rt: percent(row.rateBasisPoints),
      ...(row.supplyType === 'INTER'
        ? { iamt: rupees(row.igst) }
        : { camt: rupees(row.cgst), samt: rupees(row.sgst) }),
      csamt: rupees(row.cess),
    })),
    exp: [
      ...(withPayment.length > 0
        ? [{ exp_typ: 'WPAY' as const, inv: withPayment.map(exportInvoice) }]
        : []),
      ...(withoutPayment.length > 0
        ? [{ exp_typ: 'WOPAY' as const, inv: withoutPayment.map(exportInvoice) }]
        : []),
    ],
    cdnr: summary.cdnr.map((g) => ({ ctin: g.gstin, nt: g.documents.map((d) => note(d, tz)) })),
    cdnur: summary.cdnur.map((d) => {
      const n = note(d, tz);
      const typ =
        d.supplyCategory === 'export'
          ? d.items.some((b) => b.igst.isPositive())
            ? 'EXPWP'
            : 'EXPWOP'
          : 'B2CL';
      return {
        typ,
        ntty: n.ntty,
        nt_num: n.nt_num,
        nt_dt: n.nt_dt,
        val: n.val,
        pos: n.pos,
        itms: n.itms,
      };
    }),
    nil: {
      inv: summary.nil.map((row) => ({
        sply_ty: row.supplyType,
        expt_amt: rupees(row.exempt),
        nil_amt: rupees(row.nilRated),
        ngsup_amt: rupees(row.nonGst),
      })),
    },
    hsn: {
      data: summary.hsn.rows
        .filter((row) => row.hsnSac !== '')
        .map((row, i) => ({
          num: i + 1,
          hsn_sc: row.hsnSac,
          desc: row.description,
          uqc: row.uqc,
          qty: row.quantity === null ? 0 : row.quantity.toNumber(),
          txval: rupees(row.taxable),
          rt: percent(row.rateBasisPoints),
          iamt: rupees(row.igst),
          camt: rupees(row.cgst),
          samt: rupees(row.sgst),
          csamt: rupees(row.cess),
        })),
    },
  };
}
