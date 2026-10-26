import {
  EventDispatcher,
  InMemoryProcessedEventStore,
  parseDomainEvent,
  type EventEnvelope,
} from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { ORG_ID, NOW, testPlatform } from './__tests__/support';
import { createServiceClient } from './container';
import { allHandlers, allJobs } from './events';
import { serviceContext } from './jobs';
import { createMessagingAdapters } from './messaging';
import { type WorkerServices } from './modules/types';

const SERVICE_KEY = 'service-role-key-for-tests';

interface SeenRequest {
  readonly path: string;
  readonly apikey: string | null;
  readonly authorization: string | null;
  readonly correlationId: string | null;
}

/** Services whose client records every request and answers each with an empty JSON list. */
function recordingServices(): { services: WorkerServices; requests: SeenRequest[] } {
  const requests: SeenRequest[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const request = new Request(input, init);
    requests.push({
      path: new URL(request.url).pathname,
      apikey: request.headers.get('apikey'),
      authorization: request.headers.get('authorization'),
      correlationId: request.headers.get('x-correlation-id'),
    });
    return Promise.resolve(
      new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
  };
  const platform = testPlatform();
  const supabase = createServiceClient(
    { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY },
    'corr-service-role',
    fetchImpl,
  );
  const messaging = createMessagingAdapters(
    {
      PUSH_PROVIDER: 'mock',
      EXPO_ACCESS_TOKEN: undefined,
      EMAIL_PROVIDER: 'mock',
      SMS_PROVIDER: 'mock',
      WHATSAPP_PROVIDER: 'mock',
    },
    platform.logger,
  );
  return { services: { supabase, platform, messaging }, requests };
}

function expectServiceRoleOnly(requests: readonly SeenRequest[]): void {
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request, request.path).toMatchObject({
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      correlationId: 'corr-service-role',
    });
  }
}

describe('the service-role client', () => {
  it('runs every scheduled job against the database as the service role only', async () => {
    const { services, requests } = recordingServices();
    const { clock, logger } = services.platform;
    for (const job of allJobs(services)) {
      await job.run({}, serviceContext('corr-service-role', clock, logger));
    }
    expectServiceRoleOnly(requests);
    const paths = requests.map((r) => r.path);
    for (const workerOnly of [
      '/rest/v1/rpc/identity_due_deletions',
      '/rest/v1/rpc/notifications_due',
      '/rest/v1/rpc/billing_due_subscriptions',
      '/rest/v1/rpc/audit_purge_expired',
      '/rest/v1/rpc/reporting_refresh',
      '/rest/v1/rpc/reporting_claim_due_schedules',
      '/rest/v1/rpc/inventory_check_low_stock',
      '/rest/v1/rpc/purchasing_due_recurring_expenses',
      '/rest/v1/rpc/purchasing_remind_payables_due',
      '/rest/v1/rpc/marketplace_refresh_stale',
      '/rest/v1/recurring_journals',
    ]) {
      expect(paths).toContain(workerOnly);
    }
  });

  it('runs the event handlers as the service role only', async () => {
    const { services, requests } = recordingServices();
    const dispatcher = new EventDispatcher(
      allHandlers(services),
      new InMemoryProcessedEventStore(),
      services.platform.logger,
    );
    const envelope: EventEnvelope = {
      id: '88888888-8888-4888-8888-888888888888',
      name: 'SubscriptionChanged',
      version: 1,
      occurredAt: NOW,
      organizationId: ORG_ID,
      actorId: null,
      correlationId: 'corr-service-role',
      causationId: null,
      payload: {
        organizationId: ORG_ID,
        subscriptionId: '99999999-9999-4999-8999-999999999999',
        fromPlanCode: 'starter',
        toPlanCode: 'growth',
        status: 'active',
        effectiveAt: NOW,
        trialEndsAt: null,
        reason: 'upgrade',
      },
    };
    const event = parseDomainEvent(envelope);
    if (!event.ok) throw new Error(`fixture must parse: ${event.error.message}`);
    const report = await dispatcher.dispatch(event.value, 1);
    expect(report.outcomes.map((o) => o.handlerName).sort()).toEqual([
      'audit.onSubscriptionChanged',
      'billing-plans.invalidate-entitlements',
      'marketplace.subscriptionChanged',
      'organizations.syncPlanCode',
      'reporting.onSubscriptionChanged',
    ]);
    expectServiceRoleOnly(requests);
  });
});
