/**
 * Saves text produced by a Server Action (Tally XML, GSTR-1 JSON) as a file in the browser,
 * without a round trip through storage: the content is already in hand.
 */
export function downloadText(content: string, fileName: string, mediaType: string): void {
  const blob = new Blob([content], { type: `${mediaType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked on the next tick so the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
