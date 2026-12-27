import { PDFDocument } from 'pdf-lib';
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

/**
 * Any report of the report center as a PDF table: title, subtitle (period, branch), a generated-on
 * line, the rows (header repeated on every page) and an optional totals row. Values arrive already
 * formatted (money through `Money.format()`, dates through `src/i18n/format.ts`).
 */
export interface ReportPdfColumn {
  readonly key: string;
  readonly label: string;
  /** Share of the page width; defaults to 1. */
  readonly weight?: number;
  readonly align?: 'left' | 'right';
  readonly wrap?: boolean;
}

export interface ReportPdfModel {
  readonly title: string;
  readonly subtitle?: string | null;
  /** "Acme Stores · GSTIN 27...", shown above the title. */
  readonly organization?: string | null;
  readonly columns: readonly ReportPdfColumn[];
  readonly rows: readonly TableRow[];
  readonly totals?: TableRow | null;
  /** Shown when there are no rows. */
  readonly emptyText: string;
  readonly orientation?: 'portrait' | 'landscape';
}

export interface ReportPdfOptions {
  /** "Generated on 26 Oct 2026, 5:30 pm", formatted by the caller in the user's zone. */
  readonly generatedLabel: string;
  readonly pageOf: (page: number, pages: number) => string;
  readonly generatedAt: Date;
  readonly locale?: string;
}

export async function renderReportPdf(
  model: ReportPdfModel,
  options: ReportPdfOptions,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(model.title);
  doc.setCreator('Pravah');
  doc.setProducer('Pravah');
  doc.setLanguage(options.locale ?? 'en-IN');
  doc.setCreationDate(options.generatedAt);
  doc.setModificationDate(options.generatedAt);

  const fonts = await embedStandardFonts(doc);
  const writer = new PdfWriter(doc, fonts, model.orientation ?? 'portrait');
  if (model.organization) {
    writer.y -= 9;
    writer.text(model.organization, {
      x: MARGIN,
      size: 8.5,
      color: COLORS.muted,
      width: writer.contentWidth,
    });
  }
  writer.y -= 18;
  writer.text(model.title, { x: MARGIN, size: 16, font: fonts.bold, width: writer.contentWidth });
  if (model.subtitle) {
    writer.y -= 14;
    writer.text(model.subtitle, { x: MARGIN, size: 9.5, width: writer.contentWidth });
  }
  writer.y -= 12;
  writer.text(options.generatedLabel, {
    x: MARGIN,
    size: 8,
    color: COLORS.muted,
    width: writer.contentWidth,
  });
  writer.y -= 14;

  const columns: readonly TableColumn[] = model.columns.map((column) => ({
    key: column.key,
    label: column.label,
    weight: column.weight ?? 1,
    ...(column.align ? { align: column.align } : {}),
    ...(column.wrap ? { wrap: column.wrap } : {}),
  }));
  if (model.rows.length === 0) {
    drawTable(writer, columns, [], {});
    writer.y -= 16;
    writer.text(model.emptyText, {
      x: MARGIN,
      size: 9,
      color: COLORS.muted,
      width: writer.contentWidth,
      align: 'center',
    });
  } else {
    drawTable(writer, columns, model.rows, { totals: model.totals ?? null });
  }

  drawFooters(writer, options.pageOf, model.title);
  return doc.save();
}
