import { type Logger } from '@pravah/kernel';

/**
 * Product analytics events, typed per event so a call site cannot misspell a name or forget a
 * property. Values stay coarse (no names, phone numbers or ids of people).
 */
export interface AnalyticsEvents {
  readonly sign_in_requested: { readonly method: 'phone_otp' | 'email_otp' };
  readonly sign_in_completed: { readonly method: 'phone_otp' | 'email_otp' };
  readonly two_factor_completed: Record<string, never>;
  readonly sign_out: Record<string, never>;
  readonly mode_switched: { readonly mode: 'customer' | 'business' };
  readonly organization_switched: Record<string, never>;
  readonly push_permission_prompted: Record<string, never>;
  readonly push_permission_result: { readonly granted: boolean };
  readonly notification_opened: { readonly target: string };
  readonly deep_link_opened: { readonly target: string };
  readonly code_scanned: { readonly kind: string };
  readonly invite_accepted: Record<string, never>;
}

export type AnalyticsEventName = keyof AnalyticsEvents;

/** Port: the composition root injects the mock now and a real provider later, by env only. */
export interface AnalyticsPort {
  track<E extends AnalyticsEventName>(event: E, properties: AnalyticsEvents[E]): void;
  screen(name: string): void;
  identify(userId: string): void;
  reset(): void;
}

export type AnalyticsRecord =
  | { readonly kind: 'track'; readonly event: AnalyticsEventName; readonly properties: object }
  | { readonly kind: 'screen'; readonly name: string }
  | { readonly kind: 'identify'; readonly userId: string }
  | { readonly kind: 'reset' };

/**
 * In-memory adapter: keeps the latest records (inspectable in tests and debug builds) and logs at
 * debug level. No data leaves the device.
 */
export class MockAnalytics implements AnalyticsPort {
  private readonly buffer: AnalyticsRecord[] = [];

  constructor(
    private readonly logger: Logger,
    private readonly capacity = 100,
  ) {}

  get records(): readonly AnalyticsRecord[] {
    return [...this.buffer];
  }

  track<E extends AnalyticsEventName>(event: E, properties: AnalyticsEvents[E]): void {
    this.push({ kind: 'track', event, properties });
    this.logger.debug('analytics.track', { event, ...properties });
  }

  screen(name: string): void {
    this.push({ kind: 'screen', name });
  }

  identify(userId: string): void {
    this.push({ kind: 'identify', userId });
  }

  reset(): void {
    this.push({ kind: 'reset' });
  }

  private push(record: AnalyticsRecord): void {
    this.buffer.push(record);
    if (this.buffer.length > this.capacity) this.buffer.shift();
  }
}
