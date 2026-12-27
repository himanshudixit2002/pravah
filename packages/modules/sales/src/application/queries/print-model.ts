import { stateName } from '@pravah/tax';
import { Percentage, ok, type ActorContext, type AsyncResult, type Money } from '@pravah/kernel';
import { addDays, localDate } from '../../domain/dates';
import { buildUpiIntent } from '../../domain/upi';
import { type InvoicePrintModel } from '../../contracts/print-model';
import { PrintModelInputSchema, type PrintModelInput } from '../../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { breakupDto, moneyDto, quantityDto } from '../dto';
import { buildQr, loadInvoice } from '../invoice-support';
import { parseInput } from '../support';

const text = (m: Money) => m.format({ locale: 'en-IN' });

/**
 * The display-ready data of the branded invoice PDF (rendered by the web app with pdf-lib): seller
 * and buyer blocks, GST lines and breakup, totals, amount in words, the signed QR code and, when a
 * payee VPA is given, the UPI intent for what is due.
 */
export class GetInvoicePrintModelQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'sellers' | 'qrSigner' | 'publicBaseUrl'>) {}

  async execute(input: PrintModelInput, ctx: ActorContext): AsyncResult<InvoicePrintModel> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(PrintModelInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const p = invoice.value.snapshot();
    const seller = await this.deps.sellers.get(orgId.value, p.branchId);
    if (!seller.ok) return seller;
    const issued = p.status !== 'draft' && !p.isProforma;
    const qr = issued ? await buildQr(this.deps, invoice.value) : null;
    if (qr !== null && !qr.ok) return qr;
    const outstanding = invoice.value.outstanding();
    const payee = parsed.value.payeeVpa;
    const upi =
      payee !== undefined && issued && invoice.value.isCollectible() && p.number !== null
        ? buildUpiIntent({
            payeeVpa: payee,
            payeeName: parsed.value.payeeName ?? seller.value.displayName,
            amount: outstanding,
            note: `Invoice ${p.number}`,
            reference: p.number,
          })
        : null;
    if (upi !== null && !upi.ok) return upi;
    const t = p.totals;
    const title = p.isProforma ? 'Proforma Invoice' : t.documentKind === 'bill_of_supply' ? 'Bill of Supply' : 'Tax Invoice';
    const dueDate = p.issueDate !== null && p.paymentTermsDays !== null ? addDays(p.issueDate, p.paymentTermsDays) : null;
    return ok({
      title,
      status: p.status,
      copyLabel: 'Original for Recipient',
      seller: {
        legalName: seller.value.legalName,
        displayName: seller.value.displayName,
        gstin: seller.value.gstin,
        pan: seller.value.pan,
        stateCode: seller.value.stateCode,
        address: { ...seller.value.address },
        phone: seller.value.phone,
        email: seller.value.email,
        logoFileId: seller.value.logoFileId,
        brandColor: seller.value.brandColor,
        branchName: seller.value.branchName,
        signatureFileId: seller.value.signatureFileId,
      },
      buyer: p.customer,
      invoice: {
        id: p.id,
        number: p.number,
        issueDate: p.issueDate ?? localDate(p.createdAt),
        dueDate,
        placeOfSupply: p.placeOfSupplyStateCode,
        placeOfSupplyName: stateName(p.placeOfSupplyStateCode) ?? p.placeOfSupplyStateCode,
        reverseCharge: p.reverseCharge,
        paymentTermsDays: p.paymentTermsDays,
      },
      lines: p.lines.map((l) => ({
        lineNo: l.lineNo,
        description: l.description,
        hsnSac: l.hsnSac,
        quantity: quantityDto(l.quantity),
        quantityText: `${l.quantity.toDecimalString()} ${l.quantity.unit}`,
        unitPrice: moneyDto(l.unitPrice),
        unitPriceText: text(l.unitPrice),
        discountText: l.discountAmount.isZero() ? '' : text(l.discountAmount),
        taxableText: text(l.taxable),
        taxRateText:
          l.supplyType === 'taxable'
            ? Percentage.fromBasisPoints(l.taxRateBasisPoints).toString()
            : l.supplyType.replace('_', '-'),
        taxText: text(l.tax),
        totalText: text(l.total),
      })),
      taxBreakup: t.breakup.map((b) => ({ ...breakupDto(b), taxableText: text(b.taxable), taxText: text(b.tax) })),
      totals: [
        { label: 'Taxable value', amount: moneyDto(t.taxableTotal), text: text(t.taxableTotal) },
        { label: 'Discount', amount: moneyDto(t.discountTotal), text: text(t.discountTotal) },
        { label: 'Tax', amount: moneyDto(t.taxTotal), text: text(t.taxTotal) },
        { label: 'Round off', amount: moneyDto(t.roundOff), text: text(t.roundOff) },
      ],
      grandTotal: moneyDto(t.grandTotal),
      grandTotalText: text(t.grandTotal),
      amountInWords: t.amountInWords,
      payments: { paidText: text(p.paid), outstandingText: text(outstanding), outstanding: moneyDto(outstanding) },
      qr: qr === null ? null : { token: qr.value.token, link: qr.value.link },
      upiIntent: upi === null ? null : upi.value,
      notes: p.notes,
      terms: p.terms ?? seller.value.termsAndConditions,
      footerNote: seller.value.footerNote,
      reverseChargeNote: p.reverseCharge ? 'Tax is payable by the recipient under reverse charge.' : null,
    });
  }
}
