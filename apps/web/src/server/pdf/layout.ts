import {
  PageSizes,
  rgb,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import { toPdfSafeText, type CharacterSet } from './pdf-text';

/** Drawing primitives shared by the invoice and report renderers (A4, points, top-down cursor). */
export const MARGIN = 40;

export const COLORS = {
  text: rgb(0.11, 0.1, 0.09),
  muted: rgb(0.34, 0.33, 0.31),
  border: rgb(0.84, 0.83, 0.82),
  zebra: rgb(0.97, 0.97, 0.96),
  header: rgb(0.11, 0.38, 0.34),
  headerText: rgb(1, 1, 1),
} as const;

export interface PdfFonts {
  readonly regular: PDFFont;
  readonly bold: PDFFont;
}

export async function embedStandardFonts(doc: PDFDocument): Promise<PdfFonts> {
  const [regular, bold] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
  ]);
  return { regular, bold };
}

export type Align = 'left' | 'right' | 'center';

export interface TextOptions {
  readonly x: number;
  readonly size?: number;
  readonly font?: PDFFont;
  readonly color?: RGB;
  readonly align?: Align;
  /** Width the text is aligned within (and truncated to, with an ellipsis). */
  readonly width?: number;
}

/**
 * A page-aware writer with a cursor that moves down the page. `ensureSpace` starts a new page
 * (and redraws repeating headers through `onNewPage`) when the next block would not fit.
 */
export class PdfWriter {
  page: PDFPage;
  y: number;
  readonly pageSize: readonly [number, number];
  private readonly charset: CharacterSet;
  onNewPage: ((writer: PdfWriter) => void) | null = null;

  constructor(
    readonly doc: PDFDocument,
    readonly fonts: PdfFonts,
    orientation: 'portrait' | 'landscape' = 'portrait',
  ) {
    const [w, h] = PageSizes.A4;
    this.pageSize = orientation === 'portrait' ? [w, h] : [h, w];
    this.charset = new Set(fonts.regular.getCharacterSet());
    this.page = doc.addPage([...this.pageSize]);
    this.y = this.pageSize[1] - MARGIN;
  }

  get width(): number {
    return this.pageSize[0];
  }

  get contentWidth(): number {
    return this.pageSize[0] - 2 * MARGIN;
  }

  safe(text: string): string {
    return toPdfSafeText(text, this.charset);
  }

  newPage(): void {
    this.page = this.doc.addPage([...this.pageSize]);
    this.y = this.pageSize[1] - MARGIN;
    this.onNewPage?.(this);
  }

  /** Room for `height` points above the bottom margin, plus space reserved for the footer. */
  ensureSpace(height: number): void {
    if (this.y - height < MARGIN + 24) this.newPage();
  }

  /** Shortens text with an ellipsis until it fits `width`. */
  fit(text: string, font: PDFFont, size: number, width: number): string {
    const clean = this.safe(text);
    if (font.widthOfTextAtSize(clean, size) <= width) return clean;
    let end = clean.length;
    while (end > 0 && font.widthOfTextAtSize(`${clean.slice(0, end)}...`, size) > width) end -= 1;
    return end > 0 ? `${clean.slice(0, end)}...` : '';
  }

  /** Greedy word wrap; words longer than the line are broken. */
  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of this.safe(text).split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
        } else {
          if (line) lines.push(line);
          line =
            font.widthOfTextAtSize(word, size) <= width ? word : this.fit(word, font, size, width);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** Draws one line at the cursor's baseline (`y` is not moved). */
  text(value: string, options: TextOptions, baseline: number = this.y): void {
    const font = options.font ?? this.fonts.regular;
    const size = options.size ?? 9;
    const content =
      options.width === undefined ? this.safe(value) : this.fit(value, font, size, options.width);
    const textWidth = font.widthOfTextAtSize(content, size);
    const box = options.width ?? textWidth;
    const x =
      options.align === 'right'
        ? options.x + box - textWidth
        : options.align === 'center'
          ? options.x + (box - textWidth) / 2
          : options.x;
    this.page.drawText(content, {
      x,
      y: baseline,
      size,
      font,
      color: options.color ?? COLORS.text,
    });
  }

  /** Writes lines downwards from the cursor and moves it below them. */
  paragraph(value: string, options: TextOptions & { readonly lineHeight?: number }): void {
    const font = options.font ?? this.fonts.regular;
    const size = options.size ?? 9;
    const width = options.width ?? this.contentWidth;
    const lineHeight = options.lineHeight ?? size * 1.35;
    for (const line of this.wrap(value, font, size, width)) {
      this.ensureSpace(lineHeight);
      this.y -= lineHeight;
      this.text(line, { ...options, width, font, size });
    }
  }

  rule(color: RGB = COLORS.border, thickness = 0.75): void {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: this.width - MARGIN, y: this.y },
      thickness,
      color,
    });
  }
}

export interface TableColumn {
  readonly key: string;
  readonly label: string;
  /** Share of the table width. */
  readonly weight: number;
  readonly align?: Align;
  /** Wrap long cell text over several lines instead of truncating it. */
  readonly wrap?: boolean;
}

export type TableRow = Readonly<Record<string, string>>;

export interface TableOptions {
  readonly size?: number;
  readonly totals?: TableRow | null;
  readonly headerColor?: RGB;
}

const CELL_PADDING = 4;

function columnLayout(columns: readonly TableColumn[], width: number) {
  const total = columns.reduce((sum, column) => sum + column.weight, 0);
  let x = MARGIN;
  return columns.map((column) => {
    const columnWidth = (column.weight / total) * width;
    const layout = { column, x, width: columnWidth };
    x += columnWidth;
    return layout;
  });
}

/**
 * A table with a header row repeated on every page it spans, zebra rows, right-aligned numbers and
 * an optional bold totals row.
 */
export function drawTable(
  writer: PdfWriter,
  columns: readonly TableColumn[],
  rows: readonly TableRow[],
  options: TableOptions = {},
): void {
  const size = options.size ?? 8.5;
  const lineHeight = size * 1.3;
  const layout = columnLayout(columns, writer.contentWidth);
  const headerHeight = lineHeight + 2 * CELL_PADDING;

  const drawHeader = () => {
    writer.ensureSpace(headerHeight + lineHeight);
    writer.page.drawRectangle({
      x: MARGIN,
      y: writer.y - headerHeight,
      width: writer.contentWidth,
      height: headerHeight,
      color: options.headerColor ?? COLORS.header,
    });
    for (const cell of layout) {
      writer.text(
        cell.column.label,
        {
          x: cell.x + CELL_PADDING,
          width: cell.width - 2 * CELL_PADDING,
          size,
          font: writer.fonts.bold,
          color: COLORS.headerText,
          align: cell.column.align ?? 'left',
        },
        writer.y - CELL_PADDING - size,
      );
    }
    writer.y -= headerHeight;
  };

  const drawRow = (row: TableRow, index: number, bold: boolean) => {
    const font = bold ? writer.fonts.bold : writer.fonts.regular;
    const cellLines = layout.map((cell) =>
      cell.column.wrap
        ? writer.wrap(row[cell.column.key] ?? '', font, size, cell.width - 2 * CELL_PADDING)
        : [row[cell.column.key] ?? ''],
    );
    const lines = Math.max(1, ...cellLines.map((cell) => cell.length));
    const height = lines * lineHeight + 2 * CELL_PADDING;
    if (writer.y - height < MARGIN + 24) {
      writer.newPage();
      drawHeader();
    }
    if (index % 2 === 1 || bold) {
      writer.page.drawRectangle({
        x: MARGIN,
        y: writer.y - height,
        width: writer.contentWidth,
        height,
        color: COLORS.zebra,
      });
    }
    layout.forEach((cell, column) => {
      (cellLines[column] ?? []).forEach((line, lineIndex) => {
        writer.text(
          line,
          {
            x: cell.x + CELL_PADDING,
            width: cell.width - 2 * CELL_PADDING,
            size,
            font,
            align: cell.column.align ?? 'left',
          },
          writer.y - CELL_PADDING - size - lineIndex * lineHeight,
        );
      });
    });
    writer.y -= height;
  };

  drawHeader();
  rows.forEach((row, index) => drawRow(row, index, false));
  if (options.totals) drawRow(options.totals, rows.length, true);
  writer.page.drawLine({
    start: { x: MARGIN, y: writer.y },
    end: { x: writer.width - MARGIN, y: writer.y },
    thickness: 0.75,
    color: COLORS.border,
  });
}

/** "Page 1 of 3" (or any translated label) at the bottom of every page, plus optional left text. */
export function drawFooters(
  writer: PdfWriter,
  pageLabel: (page: number, pages: number) => string,
  leftText?: string | null,
): void {
  const pages = writer.doc.getPages();
  pages.forEach((page, index) => {
    const label = writer.safe(pageLabel(index + 1, pages.length));
    const size = 7.5;
    const labelWidth = writer.fonts.regular.widthOfTextAtSize(label, size);
    page.drawText(label, {
      x: page.getWidth() - MARGIN - labelWidth,
      y: MARGIN - 16,
      size,
      font: writer.fonts.regular,
      color: COLORS.muted,
    });
    if (leftText) {
      page.drawText(writer.fit(leftText, writer.fonts.regular, size, page.getWidth() / 2), {
        x: MARGIN,
        y: MARGIN - 16,
        size,
        font: writer.fonts.regular,
        color: COLORS.muted,
      });
    }
  });
}
