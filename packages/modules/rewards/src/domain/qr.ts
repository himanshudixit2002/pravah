import { isUuid } from '@pravah/kernel';

/**
 * Signed voucher QR payloads. The QR carries `PRV1.<organizationId>.<voucherId>.<signature>`, where the
 * signature is HMAC-SHA256 (base64url) over `PRV1|<organizationId>|<voucherId>` with a server secret
 * (`VoucherQrSigner` port). The code itself is not in the payload, so a code regenerated after a
 * collision never invalidates a signature, and nothing in the QR can be edited without detection.
 */
export const VOUCHER_QR_VERSION = 'PRV1';

const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function voucherQrMessage(organizationId: string, voucherId: string): string {
  return `${VOUCHER_QR_VERSION}|${organizationId}|${voucherId}`;
}

export function encodeVoucherQr(organizationId: string, voucherId: string, signature: string): string {
  return `${VOUCHER_QR_VERSION}.${organizationId}.${voucherId}.${signature}`;
}

export interface ParsedVoucherQr {
  readonly organizationId: string;
  readonly voucherId: string;
  readonly signature: string;
}

/** Parses the payload shape; the signature still has to be verified with the secret. */
export function parseVoucherQr(text: string): ParsedVoucherQr | null {
  const parts = text.trim().split('.');
  if (parts.length !== 4) return null;
  const [version, organizationId, voucherId, signature] = parts;
  if (version !== VOUCHER_QR_VERSION) return null;
  if (!isUuid(organizationId) || !isUuid(voucherId)) return null;
  if (signature === undefined || !SIGNATURE_PATTERN.test(signature)) return null;
  return { organizationId, voucherId, signature };
}
