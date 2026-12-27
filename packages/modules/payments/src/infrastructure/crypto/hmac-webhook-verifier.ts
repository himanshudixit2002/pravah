import { type WebhookVerifier } from '../../domain/gateway';
import { hmacSha256Hex, timingSafeEqual } from './web-crypto';

const HEX_SIGNATURE = /^[0-9a-f]{64}$/;

/**
 * Razorpay signs the raw webhook body with HMAC-SHA256 under the webhook secret and sends the hex
 * digest in `X-Razorpay-Signature`. The body must be the exact bytes received: re-serialised JSON
 * would not match. The mock gateway signs the same way, so one verifier serves both.
 */
export class HmacSha256WebhookVerifier implements WebhookVerifier {
  async verify(rawBody: string, signature: string, secret: string): Promise<boolean> {
    const given = signature.trim().toLowerCase();
    if (secret === '' || !HEX_SIGNATURE.test(given)) return false;
    return timingSafeEqual(await hmacSha256Hex(secret, rawBody), given);
  }

  sign(rawBody: string, secret: string): Promise<string> {
    return hmacSha256Hex(secret, rawBody);
  }
}
