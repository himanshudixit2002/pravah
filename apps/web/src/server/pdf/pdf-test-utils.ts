import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, type PDFPage } from 'pdf-lib';

/** Decodes a page's content streams and returns the text drawn with standard fonts (hex `Tj`). */
function pageText(page: PDFPage): string {
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => page.doc.context.lookup(ref))
      : [contents];
  const decoder = new TextDecoder('latin1');
  const winAnsi = new TextDecoder('windows-1252');
  const chunks: string[] = [];
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    const decoded = decodePDFRawStream(stream).decode();
    const source = decoder.decode(decoded);
    for (const match of source.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) {
      const hex = match[1] ?? '';
      const bytes = new Uint8Array(hex.length / 2);
      for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
      }
      chunks.push(winAnsi.decode(bytes));
    }
  }
  return chunks.join('\n');
}

export interface ParsedPdf {
  readonly document: PDFDocument;
  readonly pages: readonly string[];
  readonly text: string;
}

/** Test helper: loads PDF bytes and extracts every page's text. */
export async function parsePdf(bytes: Uint8Array): Promise<ParsedPdf> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = document.getPages().map(pageText);
  return { document, pages, text: pages.join('\n') };
}
