const SVG_DATA_PREFIX = /^data:image\/svg\+xml(?:;(?:utf-8|charset=utf-8))?,/i;

/**
 * Supabase returns the TOTP QR code as SVG markup, which auth-js prefixes with an unencoded
 * `data:` header. Characters such as `#` break such URLs, so the markup is re-encoded properly.
 */
export function qrCodeDataUrl(qrCode: string): string {
  const svg = qrCode.replace(SVG_DATA_PREFIX, '');
  const markup = svg.trimStart().startsWith('<') ? svg : decodeURIComponent(svg);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}
