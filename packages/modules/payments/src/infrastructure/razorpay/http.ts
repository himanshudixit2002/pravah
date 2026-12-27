import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { type z } from 'zod';
import { PaymentErrors } from '../../domain/errors';
import { base64 } from '../crypto/web-crypto';

export const RAZORPAY_API = 'https://api.razorpay.com';

export interface FetchInit {
  readonly method: 'GET' | 'POST';
  readonly headers: Record<string, string>;
  readonly body?: string;
}

/** The subset of `fetch` the adapter uses; injected so Node, Deno and tests share one adapter. */
export type FetchLike = (
  url: string,
  init: FetchInit,
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export interface RazorpayHttpOptions {
  readonly keyId: string;
  readonly keySecret: string;
  readonly fetch: FetchLike;
  readonly baseUrl?: string;
}

type Query = Readonly<Record<string, string | number | undefined>>;

function errorDetails(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || !('error' in body)) return {};
  const error: unknown = body.error;
  if (typeof error !== 'object' || error === null) return {};
  const e = error as Record<string, unknown>;
  return {
    gatewayCode: e.code ?? null,
    description: e.description ?? null,
    field: e.field ?? null,
  };
}

/**
 * Razorpay REST over injected fetch with HTTP Basic auth (key id and secret). 4xx answers are
 * definite refusals (`PAYMENTS_GATEWAY_REJECTED`); network failures and 5xx are retryable
 * (`PAYMENTS_GATEWAY_UNAVAILABLE`). Every 2xx body is validated with its Zod schema.
 */
export class RazorpayHttp {
  private readonly authorization: string;
  private readonly baseUrl: string;

  constructor(private readonly options: RazorpayHttpOptions) {
    this.authorization = `Basic ${base64(`${options.keyId}:${options.keySecret}`)}`;
    this.baseUrl = options.baseUrl ?? RAZORPAY_API;
  }

  get<S extends z.ZodType>(path: string, query: Query, schema: S): AsyncResult<z.output<S>> {
    const search = Object.entries(query)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    return this.send('GET', search === '' ? path : `${path}?${search}`, undefined, schema);
  }

  post<S extends z.ZodType>(path: string, body: unknown, schema: S): AsyncResult<z.output<S>> {
    return this.send('POST', path, body, schema);
  }

  private async send<S extends z.ZodType>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    schema: S,
  ): AsyncResult<z.output<S>> {
    const headers: Record<string, string> = {
      Authorization: this.authorization,
      Accept: 'application/json',
    };
    const init: FetchInit =
      body === undefined
        ? { method, headers }
        : {
            method,
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          };
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await this.options.fetch(`${this.baseUrl}${path}`, init);
    } catch (cause) {
      return err(
        PaymentErrors.GatewayUnavailable({ provider: 'razorpay', path, cause: String(cause) }),
      );
    }
    const json = await response.json().catch(() => null);
    if (response.status >= 500) {
      return err(
        PaymentErrors.GatewayUnavailable({ provider: 'razorpay', path, status: response.status }),
      );
    }
    if (!response.ok) {
      return err(
        PaymentErrors.GatewayRejected({
          provider: 'razorpay',
          path,
          status: response.status,
          ...errorDetails(json),
        }),
      );
    }
    const parsed = schema.safeParse(json);
    return parsed.success
      ? ok(parsed.data)
      : err(
          CommonErrors.Unexpected({
            provider: 'razorpay',
            path,
            issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
          }),
        );
  }
}
