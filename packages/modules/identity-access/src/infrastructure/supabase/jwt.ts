/**
 * Reads claims out of a Supabase access token without verifying it. Fine for the `session_id`
 * claim (used only to label a device row the user owns anyway); never use it for authorisation.
 */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function base64UrlDecode(input: string): string | null {
  const cleaned = input.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (!/^[A-Za-z0-9\-_]*$/.test(cleaned)) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of cleaned) {
    buffer = (buffer << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  try {
    return new TextDecoder().decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[1] === undefined) return null;
  const json = base64UrlDecode(parts[1]);
  if (json === null) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The `session_id` claim, or a stable fallback derived from the refresh token when absent. */
export function sessionIdFromTokens(accessToken: string, refreshToken: string): string {
  const claims = decodeJwtPayload(accessToken);
  const sessionId = claims?.session_id;
  if (typeof sessionId === 'string' && sessionId.length > 0) return sessionId;
  return `rt:${refreshToken.slice(0, 32)}`;
}
