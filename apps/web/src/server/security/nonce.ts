import 'server-only';
import { headers } from 'next/headers';
import { NONCE_HEADER } from './request-headers';

/**
 * The CSP nonce of this request. Next.js stamps it on its own scripts automatically; pass it to
 * anything else that renders a script: `<Script nonce={await getNonce()} src=... />`.
 */
export async function getNonce(): Promise<string | undefined> {
  return (await headers()).get(NONCE_HEADER) ?? undefined;
}
