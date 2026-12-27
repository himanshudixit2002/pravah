import { decodeCursor, isUuid, type MoneyJson } from '@pravah/kernel';
import { audienceOf, parseDeepLink, type DeepLinkConfig, type DeepLinkTarget } from '@/lib/deeplinks';

/**
 * What a customer scanned or typed on the Scan tab. Invoice codes follow the sales module's QR
 * token (`<base64url claims>.<hex HMAC>`, bare or at the end of a `/q/<token>` link): the app
 * checks the shape only, the server verifies the signature when the claim is submitted.
 */
export type ScanPayload =
  | {
      readonly kind: 'invoice';
      /** The raw token, sent unchanged to `SubmitClaimByQr`. */
      readonly token: string;
      readonly organizationId: string;
      readonly invoiceId: string;
      readonly total: MoneyJson;
      /** `YYYY-MM-DD`. */
      readonly issueDate: string;
    }
  | { readonly kind: 'link'; readonly target: DeepLinkTarget }
  | { readonly kind: 'unsupported'; readonly reason: ScanRejection };

export type ScanRejection =
  /** Nothing usable was read. */
  | 'empty'
  /** It looked like an invoice code but its parts are damaged (a cut-off paste, a torn receipt). */
  | 'malformedInvoice'
  /** A Pravah link meant for business mode (a cashier's screen). */
  | 'businessLink'
  /** Anything else: another app's QR code, a product barcode. */
  | 'foreign';

/** Version of the invoice token this app understands (sales `QR_PAYLOAD_VERSION`). */
export const INVOICE_TOKEN_VERSION = 1;
const TOKEN_PATH = '/q/';
const SIGNATURE = /^[0-9a-f]{64}$/;
const TOTAL_MINOR = /^\d{1,18}$/;
const MAX_INPUT_LENGTH = 2048;

interface WireClaims {
  readonly v: number;
  readonly o: string;
  readonly i: string;
  readonly t: string;
  readonly d: string;
}

/** A real calendar date in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isWire(value: unknown): value is WireClaims {
  if (typeof value !== 'object' || value === null) return false;
  const wire = value as Record<string, unknown>;
  return (
    wire.v === INVOICE_TOKEN_VERSION &&
    isUuid(wire.o) &&
    isUuid(wire.i) &&
    typeof wire.t === 'string' &&
    TOTAL_MINOR.test(wire.t) &&
    isIsoDate(wire.d)
  );
}

/** The token part of a scan: after the last `/q/` of a link, without query or fragment. */
function tokenCandidate(text: string): { readonly token: string; readonly fromLink: boolean } {
  const at = text.lastIndexOf(TOKEN_PATH);
  const raw = at >= 0 ? text.slice(at + TOKEN_PATH.length) : text;
  return { token: raw.split(/[?#]/)[0] ?? '', fromLink: at >= 0 };
}

/** Whether the text has the outline of an invoice token, valid or not. */
function looksLikeToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,}\.[0-9A-Za-z]{8,}$/.test(token);
}

/** Decodes an invoice token; null when it is not one or is damaged. */
export function parseInvoiceToken(
  token: string,
): Extract<ScanPayload, { kind: 'invoice' }> | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const signature = token.slice(dot + 1);
  const wire = decodeCursor<unknown>(token.slice(0, dot));
  if (!SIGNATURE.test(signature) || !isWire(wire)) return null;
  return {
    kind: 'invoice',
    token,
    organizationId: wire.o.toLowerCase(),
    invoiceId: wire.i.toLowerCase(),
    total: { amount: wire.t, currency: 'INR' },
    issueDate: wire.d,
  };
}

/**
 * Classifies a scan or a pasted code: an invoice to claim, a Pravah link the customer may open
 * (public or customer links; business links belong to business mode), or something else.
 */
export function parseScannedCode(input: string, config: DeepLinkConfig): ScanPayload {
  const text = input.trim();
  if (text === '' || text.length > MAX_INPUT_LENGTH) return { kind: 'unsupported', reason: 'empty' };

  const { token, fromLink } = tokenCandidate(text);
  const invoice = parseInvoiceToken(token);
  if (invoice !== null) return invoice;
  if (fromLink || looksLikeToken(token)) {
    return { kind: 'unsupported', reason: 'malformedInvoice' };
  }

  const target = parseDeepLink(text, config);
  if (target === null) return { kind: 'unsupported', reason: 'foreign' };
  return audienceOf(target) === 'business'
    ? { kind: 'unsupported', reason: 'businessLink' }
    : { kind: 'link', target };
}
