import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  FakeSupabase,
  MODULE_NAME,
  TEMPLATES,
  TEMPLATE_KEYS,
  createInMemoryNotifications,
  createSupabaseNotifications,
  createTemplateRegistry,
  MockPushSender,
  NOTIFICATION_SQL_FUNCTIONS,
  NOTIFICATION_TABLES,
  NotificationErrors,
  asSupabaseLike,
} from './index';

describe('notifications public API', () => {
  it('exposes its name, the catalog and the factories', () => {
    expect(MODULE_NAME).toBe('notifications');
    expect(Object.keys(TEMPLATES)).toHaveLength(TEMPLATE_KEYS.length);
    expect(createTemplateRegistry().keys()).toHaveLength(TEMPLATE_KEYS.length);
    expect(NotificationErrors.TemplateNotFound.code).toBe('NOTIFICATION_TEMPLATE_NOT_FOUND');
    expect(NOTIFICATION_TABLES.pushTokens).toBe('push_tokens');
    expect(NOTIFICATION_SQL_FUNCTIONS.enqueue).toBe('notifications_enqueue');
  });

  it('builds the in-memory module with defaults and with injected fakes', () => {
    const defaults = createInMemoryNotifications();
    expect(defaults.handlers.length).toBeGreaterThan(10);
    const module = createInMemoryNotifications({
      clock: new FixedClock(),
      ids: new SequentialIdGenerator(),
    });
    expect(module.useCases.sendPending).toBeDefined();
    expect(module.queries.listInbox).toBeDefined();
    expect(module.fakes.push).toBeInstanceOf(MockPushSender);
    expect(module.dispatcher.providers).toEqual({
      push: 'mock-push',
      email: 'mock-email',
      sms: 'mock-sms',
      whatsapp: 'mock-whatsapp',
    });
  });

  it('builds the Supabase module over any SupabaseLike client', () => {
    const db = new FakeSupabase();
    const module = createSupabaseNotifications({ client: db, push: new MockPushSender() });
    expect(module.dispatcher.providers).toEqual({
      push: 'mock-push',
      email: 'email-unconfigured',
      sms: 'sms-unconfigured',
      whatsapp: 'whatsapp-unconfigured',
    });
    expect(module.handlers.map((h) => h.name)).toContain('notifications.order-status-changed');
    // The bridge is a cast; any object with from/rpc passes through untouched.
    expect(asSupabaseLike(db as never)).toBe(db);
  });
});
