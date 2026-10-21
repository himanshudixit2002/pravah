import { CommonErrors, MemoryLogger, SequentialIdGenerator, err, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { EventCatalog, InvoiceIssued, OrganizationCreated, VoucherRedeemed } from './catalog';
import { EventDispatcher, InMemoryProcessedEventStore } from './dispatcher';
import { InMemoryEventBus } from './in-memory-bus';
import { parseDomainEvent } from './parse';
import { defineHandler } from './ports';
import { EVENT_NAMES, isEventName } from './types';

const ids = new SequentialIdGenerator();
const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const meta = () => ({
  id: ids.next(),
  occurredAt: new Date('2026-01-01T00:00:00Z'),
  organizationId: ORG,
});

describe('catalog', () => {
  it('has unique names matching keys and version 1', () => {
    for (const [key, def] of Object.entries(EventCatalog)) {
      expect(def.name).toBe(key);
      expect(def.version).toBe(1);
    }
    expect(EVENT_NAMES.length).toBeGreaterThan(40);
    expect(isEventName('InvoiceIssued')).toBe(true);
    expect(isEventName('toString')).toBe(false);
    expect(isEventName(1)).toBe(false);
  });

  it('creates validated envelopes', () => {
    const event = OrganizationCreated.create(
      {
        organizationId: ORG,
        name: 'Chai Point',
        slug: 'chai-point',
        planCode: 'starter',
        ownerUserId: USER,
        categoryKeys: ['food'],
      },
      { ...meta(), actorId: USER, correlationId: 'corr-1', causationId: 'cmd-1' },
    );
    expect(event.name).toBe('OrganizationCreated');
    expect(event.correlationId).toBe('corr-1');
    expect(event.causationId).toBe('cmd-1');
    expect(event.occurredAt).toBe('2026-01-01T00:00:00.000Z');
    expect(OrganizationCreated.matches(event)).toBe(true);
    expect(InvoiceIssued.matches(event)).toBe(false);
    const bare = OrganizationCreated.create(event.payload, {
      id: event.id,
      occurredAt: new Date(),
    });
    expect(bare.correlationId).toBe(event.id);
    expect(bare.organizationId).toBeNull();
    expect(() =>
      OrganizationCreated.create({ ...event.payload, organizationId: 'nope' }, meta()),
    ).toThrow();
  });
});

describe('parseDomainEvent', () => {
  it('round-trips and rejects bad input', () => {
    const event = VoucherRedeemed.create(
      {
        organizationId: ORG,
        voucherId: USER,
        campaignId: USER,
        customerId: USER,
        branchId: null,
        invoiceId: null,
        value: { amount: '5000', currency: 'INR' },
        accountingTreatment: 'discount_allowed',
        redeemedAt: '2026-01-01T00:00:00.000Z',
      },
      meta(),
    );
    const parsed = parseDomainEvent(JSON.parse(JSON.stringify(event)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.name).toBe('VoucherRedeemed');
      if (parsed.value.name === 'VoucherRedeemed')
        expect(parsed.value.payload.value.amount).toBe('5000');
    }
    const notEnvelope = parseDomainEvent({ nope: true });
    expect(notEnvelope.ok).toBe(false);
    if (!notEnvelope.ok) expect(notEnvelope.error.code).toBe('VALIDATION_FAILED');
    const unknown = parseDomainEvent({ ...event, name: 'Nope' });
    if (!unknown.ok) expect(unknown.error.code).toBe('EVENT_UNKNOWN');
    const version = parseDomainEvent({ ...event, version: 2 });
    if (!version.ok) expect(version.error.code).toBe('EVENT_VERSION_UNSUPPORTED');
    const payload = parseDomainEvent({ ...event, payload: { bad: true } });
    if (!payload.ok) expect(payload.error.code).toBe('EVENT_PAYLOAD_INVALID');
  });
});

describe('EventDispatcher', () => {
  const sampleEvent = () =>
    OrganizationCreated.create(
      {
        organizationId: ORG,
        name: 'A',
        slug: 'a',
        planCode: 'starter',
        ownerUserId: USER,
        categoryKeys: [],
      },
      meta(),
    );

  it('runs each handler once per event and isolates failures', async () => {
    const calls: string[] = [];
    const okHandler = defineHandler({
      name: 'test.ok',
      event: 'OrganizationCreated',
      handle: (e) => {
        calls.push(`ok:${e.payload.slug}`);
        return Promise.resolve(ok());
      },
    });
    const failing = defineHandler({
      name: 'test.fail',
      event: 'OrganizationCreated',
      handle: () => Promise.resolve(err(CommonErrors.Conflict())),
    });
    const throwing = defineHandler({
      name: 'test.throw',
      event: 'OrganizationCreated',
      handle: () => {
        throw new Error('boom');
      },
    });
    const other = defineHandler({
      name: 'test.other',
      event: 'InvoicePaid',
      handle: () => Promise.resolve(ok()),
    });
    const logger = new MemoryLogger();
    const dispatcher = new EventDispatcher(
      [okHandler, failing, throwing, other],
      new InMemoryProcessedEventStore(),
      logger,
    );
    const event = sampleEvent();
    const parsed = parseDomainEvent(event);
    if (!parsed.ok) throw new Error('unexpected');
    const first = await dispatcher.dispatch(parsed.value);
    expect(first.allSucceeded).toBe(false);
    expect(first.outcomes.map((o) => o.status)).toEqual(['handled', 'failed', 'failed']);
    expect(first.outcomes[1]?.errorCode).toBe('CONFLICT');
    expect(first.outcomes[2]?.errorMessage).toBe('boom');
    expect(logger.records.some((r) => r.level === 'warn')).toBe(true);
    expect(logger.records.some((r) => r.level === 'error')).toBe(true);
    const second = await dispatcher.dispatch(parsed.value, 2);
    expect(second.outcomes.map((o) => o.status)).toEqual(['skipped_duplicate', 'failed', 'failed']);
    expect(calls).toEqual(['ok:a']);
    expect(dispatcher.handlersFor('InvoicePaid')).toHaveLength(1);
    expect(dispatcher.handlersFor('StockLow')).toHaveLength(0);
  });

  it('rejects duplicate handler names', () => {
    const h = defineHandler({
      name: 'dup',
      event: 'InvoicePaid',
      handle: () => Promise.resolve(ok()),
    });
    expect(() => new EventDispatcher([h, h], new InMemoryProcessedEventStore())).toThrow(
      'Duplicate handler name',
    );
  });

  it('in-memory bus publishes to the dispatcher and records events', async () => {
    const bus = new InMemoryEventBus();
    const seen: string[] = [];
    bus.attach(
      new EventDispatcher(
        [
          defineHandler({
            name: 'bus.test',
            event: 'OrganizationCreated',
            handle: (e) => (seen.push(e.id), Promise.resolve(ok())),
          }),
        ],
        new InMemoryProcessedEventStore(),
      ),
    );
    const event = sampleEvent();
    await bus.publish([event]);
    expect(bus.published).toHaveLength(1);
    expect(bus.ofName('OrganizationCreated')[0]?.payload.slug).toBe('a');
    expect(bus.ofName('InvoicePaid')).toHaveLength(0);
    expect(bus.reports[0]?.allSucceeded).toBe(true);
    expect(seen).toEqual([event.id]);
    await expect(bus.publish([{ ...event, name: 'Nope' }])).rejects.toThrow('Refusing to publish');
    bus.clear();
    expect(bus.published).toHaveLength(0);
    const detached = new InMemoryEventBus();
    await detached.publish([event]);
    expect(detached.reports).toHaveLength(0);
  });
});
