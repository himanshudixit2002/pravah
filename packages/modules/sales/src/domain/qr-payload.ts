import {
  decodeCursor,
  encodeCursor,
  err,
  isUuid,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { isIsoDate, type IsoDate } from './dates';
import { SalesErrors } from './errors';

export const QR_PAYLOAD_VERSION = 1;

/** The invoice facts a QR code vouches for. */
export interface QrClaims {
  readonly organizationId: string;
  readonly invoiceId: string;
  readonly grandTotalMinor: bigint;
  readonly issueDate: IsoDate;
}

export interface QrToken {
  readonly claims: QrClaims;
  /** Lowercase hex HMAC-SHA256 of `canonicalQrMessage(claims)`. */
  readonly signature: string;
}

interface WireClaims {
  readonly v: number;
  readonly o: string;
  readonly i: string;
  readonly t: string;
  readonly d: string;
}

const SIGNATURE = /^[0-9a-f]{64}$/;
const TOKEN_PATH = '/q/';

/**
 * The exact text that is signed. Versioned and domain-separated ("pravah-invoice") so a signature
 * made for another purpose with the same secret can never pass as an invoice code.
 */
export function canonicalQrMessage(claims: QrClaims): string {
  return [
    'pravah-invoice',
    `v${QR_PAYLOAD_VERSION}`,
    claims.organizationId.toLowerCase(),
    claims.invoiceId.toLowerCase(),
    claims.grandTotalMinor.toString(),
    claims.issueDate,
  ].join('|');
}

/** `<base64url claims>.<hex signature>`: short enough for a QR code on an 80 mm receipt. */
export function encodeQrToken(token: QrToken): string {
  const wire: WireClaims = {
    v: QR_PAYLOAD_VERSION,
    o: token.claims.organizationId,
    i: token.claims.invoiceId,
    t: token.claims.grandTotalMinor.toString(),
    d: token.claims.issueDate,
  };
  return `${encodeCursor(wire)}.${token.signature}`;
}

function isWire(value: unknown): value is WireClaims {
  if (typeof value !== 'object' || value === null) return false;
  const w = value as Record<string, unknown>;
  return (
    w.v === QR_PAYLOAD_VERSION &&
    isUuid(w.o) &&
    isUuid(w.i) &&
    typeof w.t === 'string' &&
    /^\d{1,18}$/.test(w.t) &&
    isIsoDate(w.d)
  );
}

/**
 * Parses what a camera read: the bare token or a link ending in `/q/<token>`. Shape only; the
 * signature is checked by `QrSigner.verify`, never here.
 */
export function decodeQrToken(scanned: string): Result<QrToken, DomainError> {
  const text = scanned.trim();
  const at = text.lastIndexOf(TOKEN_PATH);
  const raw = at >= 0 ? text.slice(at + TOKEN_PATH.length) : text;
  const token = raw.split(/[?#]/)[0] ?? '';
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return err(SalesErrors.QrInvalid({ reason: 'format' }));
  const signature = token.slice(dot + 1);
  const wire = decodeCursor<unknown>(token.slice(0, dot));
  if (!SIGNATURE.test(signature) || !isWire(wire)) {
    return err(SalesErrors.QrInvalid({ reason: 'format' }));
  }
  return ok({
    claims: {
      organizationId: wire.o.toLowerCase(),
      invoiceId: wire.i.toLowerCase(),
      grandTotalMinor: BigInt(wire.t),
      issueDate: wire.d,
    },
    signature,
  });
}

/** The link printed under the QR code; opening it on a phone lands on the claim page. */
export function qrLink(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${TOKEN_PATH}${token}`;
}
