import { base64 } from '../crypto/web-crypto';
import { type FetchInit, type FetchLike } from './http';

type Json = Record<string, unknown>;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}

function reply(status: number, body: unknown): Reply {
  return { status, body };
}

function badRequest(description: string): Reply {
  return reply(400, { error: { code: 'BAD_REQUEST_ERROR', description, field: null } });
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

/**
 * A stateful stand-in for the Razorpay REST API, driven through the adapter's injected `fetch`.
 * It checks Basic auth, keeps orders, payments, refunds, links, subscriptions, transfers and
 * accounts, and lets tests play the payer (`payOrder`) or the network (`failNextWith`).
 */
export class FakeRazorpayApi {
  readonly requests: { method: string; path: string; body: Json | null }[] = [];
  private readonly orders = new Map<string, Json>();
  private readonly payments = new Map<string, Json>();
  private readonly links = new Map<string, Json>();
  private readonly subscriptions = new Map<string, Json>();
  private readonly transfers = new Map<string, Json>();
  private readonly accounts = new Map<string, Json>();
  private counter = 0;
  private nextFailure: number | null = null;
  private readonly expectedAuth: string;

  constructor(
    keyId: string,
    keySecret: string,
    private readonly now: () => number = () => 1_775_034_000,
  ) {
    this.expectedAuth = `Basic ${base64(`${keyId}:${keySecret}`)}`;
  }

  readonly fetch: FetchLike = (url, init) => {
    const response = this.handle(url, init);
    return Promise.resolve({
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      json: () => Promise.resolve(response.body),
    });
  };

  /** The next request answers with this HTTP status (a 5xx outage or a 4xx refusal). */
  failNextWith(status: number): void {
    this.nextFailure = status;
  }

  /** Plays the payer: a captured payment on the order (2% fee, 18% GST on the fee). */
  payOrder(orderId: string, method = 'upi'): string {
    const order = this.orders.get(orderId);
    if (!order) throw new Error(`unknown order ${orderId}`);
    const amount = num(order.amount);
    const fee = Math.round(amount * 0.02);
    const id = this.id('pay');
    this.payments.set(id, {
      id,
      entity: 'payment',
      amount,
      currency: order.currency,
      status: 'captured',
      order_id: orderId,
      method,
      amount_refunded: 0,
      fee: fee + Math.round(fee * 0.18),
      tax: Math.round(fee * 0.18),
      notes: order.notes,
      created_at: this.now(),
    });
    order.status = 'paid';
    return id;
  }

  private id(prefix: string): string {
    this.counter += 1;
    return `${prefix}_fake${this.counter.toString().padStart(8, '0')}`;
  }

  private handle(url: string, init: FetchInit): Reply {
    const parsed = new URL(url);
    const body = init.body === undefined ? null : (JSON.parse(init.body) as Json);
    this.requests.push({ method: init.method, path: parsed.pathname, body });
    if (this.nextFailure !== null) {
      const status = this.nextFailure;
      this.nextFailure = null;
      return status >= 500
        ? reply(status, { error: { code: 'SERVER_ERROR' } })
        : badRequest('refused by the fake');
    }
    if (init.headers.Authorization !== this.expectedAuth) {
      return reply(401, {
        error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' },
      });
    }
    return this.route(
      init.method,
      parsed.pathname.split('/').filter(Boolean),
      parsed.searchParams,
      body ?? {},
    );
  }

  private route(method: string, parts: string[], query: URLSearchParams, body: Json): Reply {
    const [version, resource, id, action] = parts;
    if (version === 'v2' && resource === 'accounts') return this.account(method, id, body);
    if (resource === 'orders' && method === 'POST') return this.createOrder(body);
    if (resource === 'payments' && id === undefined) return this.listPayments(query);
    if (resource === 'payments' && id !== undefined) return this.payment(method, id, action, body);
    if (resource === 'payment_links') return this.link(method, id, action, body);
    if (resource === 'subscriptions') return this.subscription(method, id, action, body);
    if (resource === 'settlements') return reply(200, { count: 0, items: [] });
    return reply(404, { error: { code: 'NOT_FOUND', description: parts.join('/') } });
  }

  private createOrder(body: Json): Reply {
    if (!(num(body.amount) >= 100)) return badRequest('The amount must be at least INR 1.00');
    const id = this.id('order');
    const order = {
      id,
      entity: 'order',
      amount: body.amount,
      currency: body.currency,
      status: 'created',
      receipt: body.receipt,
      notes: body.notes ?? [],
    };
    this.orders.set(id, order);
    return reply(200, order);
  }

  private listPayments(query: URLSearchParams): Reply {
    const from = num(query.get('from'));
    const to = num(query.get('to'));
    const skip = num(query.get('skip') ?? 0);
    const count = num(query.get('count') ?? 10);
    const items = [...this.payments.values()].filter(
      (p) => num(p.created_at) >= from && num(p.created_at) <= to,
    );
    return reply(200, {
      entity: 'collection',
      count: items.length,
      items: items.slice(skip, skip + count),
    });
  }

  private payment(method: string, id: string, action: string | undefined, body: Json): Reply {
    const payment = this.payments.get(id);
    if (!payment) return badRequest('The id provided does not exist');
    if (method === 'GET' && action === undefined) return reply(200, payment);
    if (action === 'capture') {
      if (payment.status !== 'authorized')
        return badRequest('This payment has already been captured');
      payment.status = 'captured';
      return reply(200, payment);
    }
    if (action === 'refund') {
      const left = num(payment.amount) - num(payment.amount_refunded);
      if (payment.status !== 'captured' || num(body.amount) > left) {
        return badRequest('The refund amount provided is greater than amount captured');
      }
      payment.amount_refunded = num(payment.amount_refunded) + num(body.amount);
      if (payment.amount_refunded === payment.amount) payment.status = 'refunded';
      return reply(200, {
        id: this.id('rfnd'),
        entity: 'refund',
        amount: body.amount,
        currency: payment.currency,
        payment_id: id,
        status: 'processed',
        notes: body.notes ?? [],
        created_at: this.now(),
      });
    }
    if (action === 'transfers' && method === 'POST') {
      const [first] = (body.transfers as Json[] | undefined) ?? [];
      if (!first || payment.status !== 'captured' || num(first.amount) > num(payment.amount)) {
        return badRequest('Transfer amount exceeds the payment amount');
      }
      const transfer = {
        id: this.id('trf'),
        entity: 'transfer',
        status: 'processed',
        source: id,
        recipient: first.account,
        amount: first.amount,
        currency: first.currency,
        notes: first.notes ?? [],
        processed_at: this.now(),
      };
      this.transfers.set(String(transfer.id), transfer);
      return reply(200, { entity: 'collection', count: 1, items: [transfer] });
    }
    return reply(404, { error: { code: 'NOT_FOUND' } });
  }

  private link(
    method: string,
    id: string | undefined,
    action: string | undefined,
    body: Json,
  ): Reply {
    if (method === 'POST' && id === undefined) {
      const linkId = this.id('plink');
      const link = {
        id: linkId,
        amount: body.amount,
        currency: body.currency,
        status: 'created',
        short_url: `https://rzp.io/i/${linkId}`,
        expire_by: body.expire_by ?? null,
        notes: body.notes ?? [],
      };
      this.links.set(linkId, link);
      return reply(200, link);
    }
    const link = id === undefined ? undefined : this.links.get(id);
    if (!link || action !== 'cancel') return badRequest('The id provided does not exist');
    if (link.status === 'created') link.status = 'cancelled';
    return reply(200, link);
  }

  private subscription(
    method: string,
    id: string | undefined,
    action: string | undefined,
    body: Json,
  ): Reply {
    if (method === 'POST' && id === undefined) {
      if (typeof body.plan_id !== 'string') return badRequest('plan_id is required');
      const subId = this.id('sub');
      const subscription = {
        id: subId,
        entity: 'subscription',
        plan_id: body.plan_id,
        status: 'created',
        short_url: `https://rzp.io/i/${subId}`,
        notes: body.notes ?? [],
      };
      this.subscriptions.set(subId, subscription);
      return reply(200, subscription);
    }
    const subscription = id === undefined ? undefined : this.subscriptions.get(id);
    if (!subscription || action !== 'cancel') return badRequest('The id provided does not exist');
    if (num(body.cancel_at_cycle_end) === 0) subscription.status = 'cancelled';
    return reply(200, subscription);
  }

  private account(method: string, id: string | undefined, body: Json): Reply {
    if (method === 'POST') {
      if (typeof body.email !== 'string') return badRequest('email is required');
      const accountId = this.id('acc');
      const account = { id: accountId, type: 'route', status: 'created', email: body.email };
      this.accounts.set(accountId, account);
      return reply(200, account);
    }
    const account = id === undefined ? undefined : this.accounts.get(id);
    return account ? reply(200, account) : badRequest('The id provided does not exist');
  }

  /** Lets a test activate a linked account the way the Razorpay dashboard would. */
  activateAccount(accountId: string): void {
    const account = this.accounts.get(accountId);
    if (account) account.status = 'activated';
  }
}
