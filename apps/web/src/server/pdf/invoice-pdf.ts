import { Money, type MoneyJson } from '@pravah/kernel';
import { amountInWordsEnglish } from '@pravah/tax';
import { PDFDocument, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { formatDate } from '@/i18n/format';
import {
  COLORS,
  drawFooters,
  drawTable,
  embedStandardFonts,
  MARGIN,
  PdfWriter,
  type TableColumn,
  type TableRow,
} from './layout';
import { hexToRgbUnit } from './pdf-text';

/**
 * The GST invoice as a PDF, from a typed view model the sales module's invoice maps onto (the
 * Route Handler that serves it arrives with the sales module; see README "Invoice PDF"). Pure:
 * the same model and options always produce the same bytes.
 */
export interface InvoicePdfParty {
  readonly name: string;
  readonly addressLines: readonly string[];
  readonly gstin?: string | null;
  readonly pan?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
}

export interface InvoicePdfLine {
  readonly description: string;
  readonly hsnSac: string | null;
  /** Already formatted with the unit: "2 pcs", "1.5 kg". */
  readonly quantity: string;
  readonly unitPrice: MoneyJson;
  readonly taxableValue: MoneyJson;
  /** "18%", "5% + cess 12%". */
  readonly taxRate: string;
  readonly taxAmount: MoneyJson;
  readonly total: MoneyJson;
}

export interface InvoicePdfTaxRow {
  readonly hsnSac: string | null;
  readonly taxableValue: MoneyJson;
  readonly cgst: MoneyJson;
  readonly sgst: MoneyJson;
  readonly igst: MoneyJson;
  readonly cess: MoneyJson;
  readonly totalTax: MoneyJson;
}

export interface InvoicePdfTotals {
  readonly subtotal: MoneyJson;
  readonly discount: MoneyJson;
  readonly taxableValue: MoneyJson;
  readonly cgst: MoneyJson;
  readonly sgst: MoneyJson;
  readonly igst: MoneyJson;
  readonly cess: MoneyJson;
  readonly roundOff: MoneyJson;
  readonly grandTotal: MoneyJson;
  readonly amountPaid?: MoneyJson | null;
  readonly balanceDue?: MoneyJson | null;
}

export interface InvoicePdfLogo {
  readonly bytes: Uint8Array;
  readonly type: 'png' | 'jpg';
}

/** Every fixed string on the document, translated by the caller (`common.pdf` messages). */
export interface InvoicePdfLabels {
  readonly invoiceNumber: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly placeOfSupply: string;
  readonly billTo: string;
  readonly gstin: string;
  readonly pan: string;
  readonly item: string;
  readonly hsnSac: string;
  readonly quantity: string;
  readonly rate: string;
  readonly taxable: string;
  readonly gstRate: string;
  readonly tax: string;
  readonly amount: string;
  readonly taxSummary: string;
  readonly cgst: string;
  readonly sgst: string;
  readonly igst: string;
  readonly cess: string;
  readonly totalTax: string;
  readonly subtotal: string;
  readonly discount: string;
  readonly roundOff: string;
  readonly grandTotal: string;
  readonly amountPaid: string;
  readonly balanceDue: string;
  readonly amountInWords: string;
  readonly payWithUpi: string;
  readonly bankDetails: string;
  readonly notes: string;
  readonly terms: string;
  readonly pageOf: (page: number, pages: number) => string;
}

export interface InvoicePdfModel {
  /** "TAX INVOICE", "BILL OF SUPPLY", "CREDIT NOTE"... */
  readonly documentTitle: string;
  readonly number: string;
  /** ISO dates; shown in `timeZone`. */
  readonly issueDate: string;
  readonly dueDate: string | null;
  readonly placeOfSupply: string | null;
  readonly seller: InvoicePdfParty & {
    readonly logo?: InvoicePdfLogo | null;
    /** `#rrggbb`, the business's brand colour for the header band and table headers. */
    readonly brandColor?: string | null;
  };
  readonly buyer: InvoicePdfParty;
  readonly lines: readonly InvoicePdfLine[];
  readonly taxRows: readonly InvoicePdfTaxRow[];
  readonly totals: InvoicePdfTotals;
  /** The signed invoice QR (customers scan it to claim rewards), with its caption. */
  readonly qr?: { readonly payload: string; readonly caption: string } | null;
  readonly payment?: {
    readonly upiId?: string | null;
    readonly bankName?: string | null;
    readonly accountName?: string | null;
    readonly accountNumber?: string | null;
    readonly ifsc?: string | null;
  } | null;
  readonly notes?: string | null;
  readonly terms?: readonly string[];
  readonly footer?: string | null;
}

export interface InvoicePdfOptions {
  readonly labels: InvoicePdfLabels;
  /** Money and date formatting (en-IN by default: standard fonts cannot draw Devanagari). */
  readonly locale?: string;
  readonly timeZone?: string;
  /** Recorded as the document's creation date (pass the request clock's now). */
  readonly generatedAt: Date;
}

const QR_SIZE = 96;
const LOGO_MAX = { width: 120, height: 48 } as const;

function formatMoney(value: MoneyJson, locale: string): string {
  return Money.fromJSON(value).format({ locale });
}

function isZero(value: MoneyJson): boolean {
  return /^-?0+$/.test(value.amount);
}

export async function renderInvoicePdf(
  model: InvoicePdfModel,
  options: InvoicePdfOptions,
): Promise<Uint8Array> {
  const locale = options.locale ?? 'en-IN';
  const { labels } = options;
  const money = (value: MoneyJson) => formatMoney(value, locale);
  const date = (iso: string) =>
    formatDate(iso, { locale, ...(options.timeZone ? { timeZone: options.timeZone } : {}) });

  const doc = await PDFDocument.create();
  doc.setTitle(`${model.documentTitle} ${model.number}`);
  doc.setAuthor(model.seller.name);
  doc.setSubject(model.documentTitle);
  doc.setCreator('Pravah');
  doc.setProducer('Pravah');
  doc.setLanguage(locale);
  doc.setCreationDate(options.generatedAt);
  doc.setModificationDate(options.generatedAt);

  const fonts = await embedStandardFonts(doc);
  const writer = new PdfWriter(doc, fonts);
  const brand = hexToRgbUnit(model.seller.brandColor);
  const accent = brand ? rgb(brand[0], brand[1], brand[2]) : COLORS.header;

  // Header band and seller block (left), document identity (right).
  writer.page.drawRectangle({
    x: 0,
    y: writer.pageSize[1] - 6,
    width: writer.width,
    height: 6,
    color: accent,
  });
  const top = writer.y;
  let leftY = top;
  if (model.seller.logo) {
    const image =
      model.seller.logo.type === 'png'
        ? await doc.embedPng(model.seller.logo.bytes)
        : await doc.embedJpg(model.seller.logo.bytes);
    const scale = Math.min(LOGO_MAX.width / image.width, LOGO_MAX.height / image.height, 1);
    const height = image.height * scale;
    writer.page.drawImage(image, {
      x: MARGIN,
      y: top - height,
      width: image.width * scale,
      height,
    });
    leftY -= height + 8;
  }
  const sellerLines: [string, number, boolean][] = [
    [model.seller.name, 13, true],
    ...model.seller.addressLines.map((line): [string, number, boolean] => [line, 8.5, false]),
    ...(model.seller.gstin
      ? [[`${labels.gstin}: ${model.seller.gstin}`, 8.5, true] as [string, number, boolean]]
      : []),
    ...(model.seller.pan
      ? [[`${labels.pan}: ${model.seller.pan}`, 8.5, false] as [string, number, boolean]]
      : []),
    ...[model.seller.phone, model.seller.email]
      .filter((value): value is string => Boolean(value))
      .map((value): [string, number, boolean] => [value, 8.5, false]),
  ];
  for (const [text, size, bold] of sellerLines) {
    leftY -= size * 1.35;
    writer.text(text, {
      x: MARGIN,
      size,
      font: bold ? fonts.bold : fonts.regular,
      width: writer.contentWidth * 0.55,
    });
  }

  const rightX = MARGIN + writer.contentWidth * 0.55;
  const rightWidth = writer.contentWidth * 0.45;
  let rightY = top - 16;
  writer.text(
    model.documentTitle.toUpperCase(),
    { x: rightX, width: rightWidth, size: 16, font: fonts.bold, align: 'right', color: accent },
    rightY,
  );
  const identity: [string, string][] = [
    [labels.invoiceNumber, model.number],
    [labels.issueDate, date(model.issueDate)],
    ...(model.dueDate ? [[labels.dueDate, date(model.dueDate)] as [string, string]] : []),
    ...(model.placeOfSupply
      ? [[labels.placeOfSupply, model.placeOfSupply] as [string, string]]
      : []),
  ];
  for (const [label, value] of identity) {
    rightY -= 13;
    writer.text(
      `${label}: ${value}`,
      { x: rightX, width: rightWidth, size: 9, align: 'right' },
      rightY,
    );
  }
  writer.y = Math.min(leftY, rightY) - 18;
  writer.rule();

  // Bill to.
  writer.y -= 16;
  writer.text(labels.billTo.toUpperCase(), {
    x: MARGIN,
    size: 8,
    font: fonts.bold,
    color: COLORS.muted,
  });
  writer.y -= 13;
  writer.text(model.buyer.name, {
    x: MARGIN,
    size: 10.5,
    font: fonts.bold,
    width: writer.contentWidth,
  });
  const buyerLines = [
    ...model.buyer.addressLines,
    ...(model.buyer.gstin ? [`${labels.gstin}: ${model.buyer.gstin}`] : []),
    ...[model.buyer.phone, model.buyer.email].filter((value): value is string => Boolean(value)),
  ];
  for (const line of buyerLines) {
    writer.y -= 11.5;
    writer.text(line, { x: MARGIN, size: 8.5, width: writer.contentWidth });
  }
  writer.y -= 16;

  // Line items.
  const lineColumns: readonly TableColumn[] = [
    { key: 'index', label: '#', weight: 0.35 },
    { key: 'item', label: `${labels.item} / ${labels.hsnSac}`, weight: 3.2, wrap: true },
    { key: 'quantity', label: labels.quantity, weight: 0.9, align: 'right' },
    { key: 'rate', label: labels.rate, weight: 1.2, align: 'right' },
    { key: 'taxable', label: labels.taxable, weight: 1.3, align: 'right' },
    { key: 'gstRate', label: labels.gstRate, weight: 0.9, align: 'right' },
    { key: 'tax', label: labels.tax, weight: 1.1, align: 'right' },
    { key: 'amount', label: labels.amount, weight: 1.3, align: 'right' },
  ];
  const lineRows: TableRow[] = model.lines.map((line, index) => ({
    index: String(index + 1),
    item: line.hsnSac ? `${line.description}\n${labels.hsnSac}: ${line.hsnSac}` : line.description,
    quantity: line.quantity,
    rate: money(line.unitPrice),
    taxable: money(line.taxableValue),
    gstRate: line.taxRate,
    tax: money(line.taxAmount),
    amount: money(line.total),
  }));
  drawTable(writer, lineColumns, lineRows, { headerColor: accent });

  // GST breakup.
  if (model.taxRows.length > 0) {
    writer.y -= 18;
    writer.ensureSpace(60);
    writer.text(labels.taxSummary.toUpperCase(), {
      x: MARGIN,
      size: 8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    writer.y -= 8;
    const taxColumns: readonly TableColumn[] = [
      { key: 'hsn', label: labels.hsnSac, weight: 1.2 },
      { key: 'taxable', label: labels.taxable, weight: 1.3, align: 'right' },
      { key: 'cgst', label: labels.cgst, weight: 1.1, align: 'right' },
      { key: 'sgst', label: labels.sgst, weight: 1.1, align: 'right' },
      { key: 'igst', label: labels.igst, weight: 1.1, align: 'right' },
      { key: 'cess', label: labels.cess, weight: 1, align: 'right' },
      { key: 'total', label: labels.totalTax, weight: 1.3, align: 'right' },
    ];
    drawTable(
      writer,
      taxColumns,
      model.taxRows.map((row) => ({
        hsn: row.hsnSac ?? '-',
        taxable: money(row.taxableValue),
        cgst: money(row.cgst),
        sgst: money(row.sgst),
        igst: money(row.igst),
        cess: money(row.cess),
        total: money(row.totalTax),
      })),
      { headerColor: accent, size: 8 },
    );
  }

  // Totals (right) with the amount in words (left).
  const totals = model.totals;
  const totalRows: [string, MoneyJson, boolean][] = [
    [labels.subtotal, totals.subtotal, false],
    ...(isZero(totals.discount)
      ? []
      : [[labels.discount, totals.discount, false] as [string, MoneyJson, boolean]]),
    [labels.taxable, totals.taxableValue, false],
    ...(
      [
        [labels.cgst, totals.cgst],
        [labels.sgst, totals.sgst],
        [labels.igst, totals.igst],
        [labels.cess, totals.cess],
        [labels.roundOff, totals.roundOff],
      ] as const
    )
      .filter(([, value]) => !isZero(value))
      .map(([label, value]): [string, MoneyJson, boolean] => [label, value, false]),
    [labels.grandTotal, totals.grandTotal, true],
    ...(totals.amountPaid
      ? [[labels.amountPaid, totals.amountPaid, false] as [string, MoneyJson, boolean]]
      : []),
    ...(totals.balanceDue
      ? [[labels.balanceDue, totals.balanceDue, true] as [string, MoneyJson, boolean]]
      : []),
  ];
  writer.y -= 14;
  writer.ensureSpace(totalRows.length * 14 + 40);
  const blockTop = writer.y;
  const totalsX = MARGIN + writer.contentWidth * 0.55;
  const totalsWidth = writer.contentWidth * 0.45;
  for (const [label, value, bold] of totalRows) {
    writer.y -= bold ? 15 : 13;
    const font = bold ? fonts.bold : fonts.regular;
    const size = bold ? 10 : 9;
    writer.text(label, { x: totalsX, size, font, width: totalsWidth * 0.5 });
    writer.text(money(value), {
      x: totalsX + totalsWidth * 0.5,
      width: totalsWidth * 0.5,
      size,
      font,
      align: 'right',
    });
  }
  const totalsBottom = writer.y;
  writer.y = blockTop;
  const words = amountInWordsEnglish(Money.fromJSON(totals.grandTotal));
  if (words.ok) {
    writer.y -= 13;
    writer.text(labels.amountInWords.toUpperCase(), {
      x: MARGIN,
      size: 8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    writer.paragraph(words.value, {
      x: MARGIN,
      width: writer.contentWidth * 0.5,
      size: 9,
      font: fonts.bold,
    });
  }
  writer.y = Math.min(writer.y, totalsBottom) - 18;

  // QR and payment details.
  if (model.qr || model.payment) {
    writer.ensureSpace(QR_SIZE + 24);
    const sectionTop = writer.y;
    let textX = MARGIN;
    if (model.qr) {
      const png = await QRCode.toBuffer(model.qr.payload, {
        type: 'png',
        errorCorrectionLevel: 'M',
        margin: 1,
        width: QR_SIZE * 3,
      });
      const image = await doc.embedPng(new Uint8Array(png));
      writer.page.drawImage(image, {
        x: MARGIN,
        y: sectionTop - QR_SIZE,
        width: QR_SIZE,
        height: QR_SIZE,
      });
      writer.text(
        model.qr.caption,
        { x: MARGIN, width: QR_SIZE, size: 7, align: 'center', color: COLORS.muted },
        sectionTop - QR_SIZE - 10,
      );
      textX = MARGIN + QR_SIZE + 16;
    }
    let paymentY = sectionTop;
    const payment = model.payment;
    if (payment?.upiId) {
      paymentY -= 11;
      writer.text(
        `${labels.payWithUpi}: ${payment.upiId}`,
        { x: textX, size: 9, font: fonts.bold },
        paymentY,
      );
    }
    const bank = [
      payment?.bankName,
      payment?.accountName,
      payment?.accountNumber,
      payment?.ifsc,
    ].filter((value): value is string => Boolean(value));
    if (bank.length > 0) {
      paymentY -= 14;
      writer.text(
        labels.bankDetails,
        { x: textX, size: 8, font: fonts.bold, color: COLORS.muted },
        paymentY,
      );
      for (const line of bank) {
        paymentY -= 11;
        writer.text(line, { x: textX, size: 8.5 }, paymentY);
      }
    }
    writer.y = Math.min(sectionTop - QR_SIZE - 18, paymentY - 8);
  }

  // Notes and terms.
  if (model.notes) {
    writer.y -= 6;
    writer.ensureSpace(30);
    writer.text(labels.notes.toUpperCase(), {
      x: MARGIN,
      size: 8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    writer.paragraph(model.notes, { x: MARGIN, size: 8.5 });
  }
  if (model.terms && model.terms.length > 0) {
    writer.y -= 10;
    writer.ensureSpace(30);
    writer.text(labels.terms.toUpperCase(), {
      x: MARGIN,
      size: 8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    model.terms.forEach((term, index) => {
      writer.paragraph(`${index + 1}. ${term}`, { x: MARGIN, size: 8, color: COLORS.muted });
    });
  }

  drawFooters(writer, labels.pageOf, model.footer ?? null);
  return doc.save();
}
