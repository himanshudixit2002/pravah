/** Digits only, truncated to the code length. Pasted "123-456" becomes "123456". */
export function sanitizeOtp(raw: string, length: number): string {
  return raw.replace(/\D/g, '').slice(0, Math.max(0, length));
}

/** One entry per cell: the digit or an empty string. */
export function otpCells(value: string, length: number): string[] {
  const cells: string[] = [];
  for (let i = 0; i < length; i += 1) cells.push(value[i] ?? '');
  return cells;
}

/** Index of the cell the caret sits in: the next empty one, or the last cell when complete. */
export function otpActiveIndex(value: string, length: number): number {
  return Math.min(value.length, Math.max(0, length - 1));
}
