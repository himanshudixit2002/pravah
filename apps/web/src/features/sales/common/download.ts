/** Saves text the server produced (a CSV export) as a file, without another round trip. */
export function downloadText(content: string, filename: string, type = 'text/csv;charset=utf-8'): void {
  // A byte-order mark makes spreadsheet apps read UTF-8 (₹, Devanagari) correctly.
  const blob = new Blob(['﻿', content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Reads a picked file as UTF-8 text (CSV imports are parsed by the module on the server). */
export function readFileText(file: File): Promise<string> {
  return file.text();
}
