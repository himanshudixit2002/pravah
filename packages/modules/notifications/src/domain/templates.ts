import { err, ok, type Result } from '@pravah/kernel';
import { type NotificationCategory } from './categories';
import { type Channel } from './channels';
import { NotificationErrors } from './errors';
import { type Locale } from './locale';

/**
 * Every template key the system can send. Adding a key here without a definition in the catalog is a
 * type error, so there are no magic strings anywhere.
 */
export const TEMPLATE_KEYS = [
  'order.status_changed',
  'claim.submitted',
  'claim.approved',
  'claim.rejected',
  'voucher.issued',
  'voucher.expiring',
  'voucher.expired',
  'draw.reminder',
  'draw.completed',
  'winner.announced',
  'prize.claim_reminder',
  'stock.low',
  'invoice.overdue',
  'invoice.issued',
  'payment.received',
  'plan.limit_reached',
  'member.invited',
  'login.new_device',
  'announcement.published',
] as const;

export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export function isTemplateKey(value: unknown): value is TemplateKey {
  return typeof value === 'string' && (TEMPLATE_KEYS as readonly string[]).includes(value);
}

/** `high` bypasses quiet hours and digests (security alerts, prizes). */
export type TemplatePriority = 'normal' | 'high';

export interface RenderedNotification {
  readonly title: string;
  readonly body: string;
  readonly deepLink: string | null;
  /** Extra payload for the client (ids the screen needs). Always JSON-serialisable. */
  readonly data: Readonly<Record<string, unknown>>;
}

export interface RenderOptions {
  /** IANA zone used to print dates and times; defaults to the Indian zone. */
  readonly timezone?: string;
}

/** The subset of a Zod schema the domain relies on, so the catalog can use Zod without the domain importing it. */
export interface ParamsSchema<P> {
  safeParse(input: unknown): ParamsParseResult<P>;
}

export type ParamsParseResult<P> =
  | { readonly success: true; readonly data: P }
  | {
      readonly success: false;
      readonly error: {
        readonly issues: readonly {
          readonly path: readonly PropertyKey[];
          readonly message: string;
        }[];
      };
    };

export interface DigestOptions {
  /** Notifications of this template are held and summarised in one push per window. */
  readonly windowMinutes: number;
}

export interface TemplateOptions<P> {
  readonly category: NotificationCategory;
  readonly channels: readonly Channel[];
  readonly params: ParamsSchema<P>;
  readonly priority?: TemplatePriority;
  readonly digest?: DigestOptions;
  render(params: P, locale: Locale, options?: RenderOptions): RenderedNotification;
}

export interface TemplateDefinition<K extends TemplateKey = TemplateKey, P = unknown> {
  readonly key: K;
  readonly version: number;
  readonly category: NotificationCategory;
  readonly channels: readonly Channel[];
  readonly priority: TemplatePriority;
  readonly digest: DigestOptions | null;
  parseParams(input: unknown): Result<P>;
  render(params: P, locale: Locale, options?: RenderOptions): RenderedNotification;
}

/** Params type of a template definition. */
export type TemplateParamsOf<T> = T extends TemplateDefinition<TemplateKey, infer P> ? P : never;

export function defineTemplate<K extends TemplateKey, P>(
  key: K,
  version: number,
  options: TemplateOptions<P>,
): TemplateDefinition<K, P> {
  if (!Number.isInteger(version) || version < 1) {
    throw new RangeError(`Template ${key}: version must be a positive integer`);
  }
  if (options.channels.length === 0) {
    throw new RangeError(`Template ${key}: at least one channel is required`);
  }
  if (options.digest && options.digest.windowMinutes < 1) {
    throw new RangeError(`Template ${key}: digest window must be at least one minute`);
  }
  return {
    key,
    version,
    category: options.category,
    channels: [...new Set(options.channels)],
    priority: options.priority ?? 'normal',
    digest: options.digest ?? null,
    parseParams(input) {
      const parsed = options.params.safeParse(input);
      if (parsed.success) return ok(parsed.data);
      return err(
        NotificationErrors.InvalidTemplateParams({
          templateKey: key,
          issues: parsed.error.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`),
        }),
      );
    },
    render: (params, locale, renderOptions) => options.render(params, locale, renderOptions),
  };
}

/** Looks templates up by key. Built once from the catalog and shared by the service and the jobs. */
export class TemplateRegistry {
  private readonly byKey = new Map<TemplateKey, TemplateDefinition>();

  constructor(definitions: readonly TemplateDefinition[]) {
    for (const definition of definitions) {
      if (this.byKey.has(definition.key)) {
        throw new Error(`Duplicate template definition: ${definition.key}`);
      }
      this.byKey.set(definition.key, definition);
    }
  }

  get(key: TemplateKey): TemplateDefinition | null {
    return this.byKey.get(key) ?? null;
  }

  require(key: string): Result<TemplateDefinition> {
    const found = isTemplateKey(key) ? this.byKey.get(key) : undefined;
    return found ? ok(found) : err(NotificationErrors.TemplateNotFound({ templateKey: key }));
  }

  keys(): readonly TemplateKey[] {
    return [...this.byKey.keys()];
  }

  all(): readonly TemplateDefinition[] {
    return [...this.byKey.values()];
  }
}
