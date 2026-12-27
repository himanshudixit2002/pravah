import { Money, asId, ok, unlimitedEntitlements } from '@pravah/kernel';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { Draw } from '../../domain/draw/draw';
import { type DrawProof } from '../../domain/draw/proof';
import { CustomersModuleDirectory } from '../customers-directory';
import { createSupabaseEngagement } from '../factories';
import {
  InMemoryBlocklistLookup,
  InMemoryCustomerDirectory,
  InMemoryEngagementStore,
  InMemoryRiskSignalSink,
} from '../in-memory';
import {
  PlatformAdminBlocklistLookup,
  PlatformAdminRiskSignalSink,
} from '../platform-admin-adapters';
import { MockCaptchaVerifier } from '../services';
import { type SupabaseFilter, type SupabaseLike, type SupabaseResponse } from './client';
import { SupabaseDrawRepository } from './draw-repository';
import { mapSupabaseError } from './errors';
import { SupabaseLoyaltyAccountRepository } from './loyalty-repositories';
import { DrawProofsTablePublisher } from './publishers';
import { SupabaseEngagementReadModel } from './read-model';
import {
  ConfigRowSchema,
  DrawRowSchema,
  ProgramRowSchema,
  WinnerRowSchema,
  toConfigProps,
  toDrawProps,
  toProgramProps,
  toWinnerProps,
} from './rows';

interface Call {
  readonly target: string;
  readonly args: Record<string, unknown>;
  readonly ops: string[];
}

/** Records every call and answers RPCs and table reads from canned data. */
class RecordingSupabase implements SupabaseLike {
  readonly calls: Call[] = [];

  constructor(
    private readonly data: Record<string, unknown> = {},
    private readonly errors: Record<string, SupabaseResponse['error']> = {},
  ) {}

  private respond(key: string): Promise<SupabaseResponse> {
    return Promise.resolve({ data: this.data[key] ?? null, error: this.errors[key] ?? null });
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<SupabaseResponse> {
    this.calls.push({ target: fn, args, ops: [] });
    return this.respond(fn);
  }

  from(table: string) {
    const call: Call = { target: table, args: {}, ops: [] };
    this.calls.push(call);
    const respond = () => this.respond(table);
    const filter: SupabaseFilter = {
      select: (c?: string) => (call.ops.push(`select ${c ?? '*'}`), filter),
      eq: (c: string, v: unknown) => (call.ops.push(`eq ${c}=${String(v)}`), filter),
      in: (c: string) => (call.ops.push(`in ${c}`), filter),
      is: (c: string) => (call.ops.push(`is ${c}`), filter),
      lt: (c: string, v: unknown) => (call.ops.push(`lt ${c}=${String(v)}`), filter),
      gte: (c: string) => (call.ops.push(`gte ${c}`), filter),
      or: (f: string) => (call.ops.push(`or ${f}`), filter),
      order: (c: string) => (call.ops.push(`order ${c}`), filter),
      limit: (n: number) => (call.ops.push(`limit ${n}`), filter),
      maybeSingle: () => respond(),
      then: (onfulfilled, onrejected) => respond().then(onfulfilled, onrejected),
    };
    return { select: filter.select, insert: () => filter, update: () => filter };
  }
}

const ORG = '00000000-0000-4000-8000-0000000000a0';
const DRAW_ROW = {
  id: 'd0000000-0000-4000-8000-000000000001',
  organization_id: ORG,
  campaign_id: '30000000-0000-4000-8000-000000000001',
  name: 'Diwali draw',
  description: null,
  status: 'committed',
  mode: 'manual',
  scheduled_at: '2026-11-15T14:30:00+00:00',
  entries_close_at: '2026-11-15T12:00:00+00:00',
  timezone: 'Asia/Kolkata',
  entropy_source: 'draw_date',
  entropy_announced: '2026-11-15',
  one_prize_per_customer: true,
  terms: 'T&C',
  jurisdiction: 'IN',
  eligible_regions: [],
  minimum_age: 18,
  free_entry_enabled: false,
  seed_commitment_hash: 'a'.repeat(64),
  committed_entry_list_hash: 'b'.repeat(64),
  committed_entry_count: 3,
  algorithm_version: 'pravah-draw-v1',
  committed_at: '2026-11-15T12:00:00+00:00',
  started_at: null,
  completed_at: null,
  cancelled_at: null,
  cancel_reason: null,
  proof_file_id: null,
  version: 3,
  created_at: '2026-11-01T09:00:00+00:00',
  updated_at: '2026-11-15T12:00:00+00:00',
  tiers: [
    {
      id: 'e0000000-0000-4000-8000-000000000001',
      tierNo: 1,
      name: 'Watch',
      prizeId: 'a0000000-0000-4000-8000-000000000001',
      winnerCount: 1,
      alternateCount: 1,
    },
  ],
};
const LEDGER_ROW = {
  id: '90000000-0000-4000-8000-000000000001',
  seq: 7,
  organization_id: ORG,
  customer_id: 'c0000000-0000-4000-8000-000000000001',
  delta: -30,
  balance_after: 70,
  kind: 'redeem',
  source_type: 'redemption',
  source_id: 'pos',
  source_invoice_id: null,
  campaign_id: null,
  lot_id: null,
  expires_at: null,
  details: { value: { amount: '750', currency: 'INR' } },
  at: '2026-11-02T10:00:00.000+00:00',
};

const PROOF: DrawProof = {
  algorithmVersion: 'pravah-draw-v1',
  drawId: DRAW_ROW.id,
  seedCommitmentHash: 'a'.repeat(64),
  serverSeed: '0f'.repeat(32),
  entropy: '2026-11-15',
  committedEntryListHash: 'b'.repeat(64),
  entryListHash: 'b'.repeat(64),
  digest: 'c'.repeat(64),
  onePrizePerParticipant: true,
  tiers: [],
  entries: [],
  excluded: [],
  results: [],
};

function draw(): Draw {
  const parsed = DrawRowSchema.parse(DRAW_ROW);
  return Draw.rehydrate(toDrawProps(parsed));
}

describe('Supabase composition', () => {
  it('accepts a real supabase-js client (no TS2589, no network at construction)', () => {
    const client = createClient('http://127.0.0.1:54321', 'test-anon-key');
    const store = new InMemoryEngagementStore(
      { now: () => new Date() },
      { next: <B extends string>() => asId<B>('00000000-0000-4000-8000-000000000001') },
    );
    const { module } = createSupabaseEngagement({
      client,
      serviceClient: client,
      entitlements: unlimitedEntitlements,
      customers: new InMemoryCustomerDirectory(store),
      captcha: new MockCaptchaVerifier(),
      riskSignals: new InMemoryRiskSignalSink(),
      blocklist: new InMemoryBlocklistLookup(),
    });
    expect(module.handlers).toHaveLength(7);
    expect(typeof module.useCases.runDraw.execute).toBe('function');
  });
});

describe('Supabase draw adapters', () => {
  it('commits through the session client with the entry ids and the hash the domain computed', async () => {
    const session = new RecordingSupabase({ engagement_commit_draw: DRAW_ROW });
    const service = new RecordingSupabase();
    const repo = new SupabaseDrawRepository(session, service);
    const committed = await repo.commit(draw(), [asId('10000000-0000-4000-8000-000000000001')], 2);
    expect(committed.ok && committed.value.status).toBe('committed');
    expect(session.calls[0]).toMatchObject({
      target: 'engagement_commit_draw',
      args: {
        p_entry_ids: ['10000000-0000-4000-8000-000000000001'],
        p_entry_list_hash: 'b'.repeat(64),
        p_expected_version: 2,
      },
    });
    expect(service.calls).toHaveLength(0);
  });

  it('stores seeds and runs only through the service client, and maps the frozen run state', async () => {
    const session = new RecordingSupabase({
      engagement_start_draw: {
        draw: { ...DRAW_ROW, status: 'running' },
        participants: [
          {
            entryId: '10000000-0000-4000-8000-000000000001',
            customerId: 'c0000000-0000-4000-8000-000000000001',
            participantKey: '0123456789abcdef',
            weight: 2,
          },
        ],
        excluded: [
          {
            entryId: '10000000-0000-4000-8000-000000000002',
            customerId: 'c0000000-0000-4000-8000-000000000002',
            participantKey: 'fedcba9876543210',
            weight: 1,
            reason: 'invoice_voided',
          },
        ],
      },
    });
    const service = new RecordingSupabase({
      engagement_schedule_draw: { ...DRAW_ROW, status: 'scheduled' },
      engagement_draw_secret: '0f'.repeat(32),
    });
    const repo = new SupabaseDrawRepository(session, service);
    await repo.schedule(draw(), '0f'.repeat(32), 1);
    expect(service.calls[0]).toMatchObject({
      target: 'engagement_schedule_draw',
      args: { p_seed: '0f'.repeat(32), p_seed_commitment: 'a'.repeat(64) },
    });
    const started = await repo.start(draw(), [asId('50000000-0000-4000-8000-000000000002')], 3);
    expect(started.ok && started.value.state.participants[0]?.weight).toBe(2);
    expect(started.ok && started.value.state.excluded[0]?.reason).toBe('invoice_voided');
    expect(session.calls[0]?.args).toMatchObject({
      p_voided_invoice_ids: ['50000000-0000-4000-8000-000000000002'],
    });
  });
});

describe('Supabase loyalty adapter', () => {
  it('redeems through the caller session with the idempotency key and earns through the service client', async () => {
    const session = new RecordingSupabase({
      engagement_redeem_points: { entries: [LEDGER_ROW], replayed: false },
    });
    const service = new RecordingSupabase({
      engagement_earn_points: {
        entries: [
          { ...LEDGER_ROW, delta: 100, balance_after: 100, kind: 'earn', source_type: 'invoice' },
        ],
        replayed: false,
      },
    });
    const repo = new SupabaseLoyaltyAccountRepository(session, service);
    const redeemed = await repo.redeem({
      organizationId: asId(ORG),
      customerId: asId('c0000000-0000-4000-8000-000000000001'),
      entryId: asId('90000000-0000-4000-8000-000000000001'),
      points: 30,
      invoiceId: null,
      reference: 'pos',
      idempotencyKey: 'pos-key-1',
      now: new Date(),
    });
    expect(redeemed.ok && redeemed.value.entries[0]).toMatchObject({
      delta: -30,
      balanceAfter: 70,
      kind: 'redeem',
    });
    expect(session.calls[0]).toMatchObject({
      target: 'engagement_redeem_points',
      args: { p_points: 30, p_idempotency_key: 'pos-key-1' },
    });
    const earned = await repo.earn({
      organizationId: asId(ORG),
      customerId: asId('c0000000-0000-4000-8000-000000000001'),
      entryId: asId('90000000-0000-4000-8000-000000000002'),
      points: 100,
      sourceType: 'invoice',
      sourceId: 'inv',
      sourceInvoiceId: null,
      campaignId: null,
      expiresAt: null,
      details: {},
      expectedMultiplierBp: 20000,
      now: new Date(),
    });
    expect(earned.ok && earned.value.entries[0]?.balanceAfter).toBe(100);
    expect(service.calls[0]?.args).toMatchObject({
      p_expected_multiplier_bp: 20000,
      p_points: 100,
    });
  });

  it('maps SQL errors onto domain codes', async () => {
    const session = new RecordingSupabase(
      {},
      { engagement_redeem_points: { message: 'POINTS_INSUFFICIENT: balance 3', code: 'P0001' } },
    );
    const repo = new SupabaseLoyaltyAccountRepository(session, session);
    const refused = await repo.redeem({
      organizationId: asId(ORG),
      customerId: asId('c0000000-0000-4000-8000-000000000001'),
      entryId: asId('90000000-0000-4000-8000-000000000003'),
      points: 30,
      invoiceId: null,
      reference: null,
      idempotencyKey: null,
      now: new Date(),
    });
    expect(!refused.ok && refused.error.code).toBe('POINTS_INSUFFICIENT');
    expect(
      mapSupabaseError({ message: 'permission denied for function x', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'duplicate key', code: '23505' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'fk', code: '23503' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'boom', code: 'XX000' }).code).toBe('UNEXPECTED');
    expect(
      mapSupabaseError({ message: 'DRAW_NOT_DUE: 2026-11-15T14:30:00.000Z' }).details.reason,
    ).toBe('2026-11-15T14:30:00.000Z');
  });
});

describe('row mapping', () => {
  it('maps winners with their claim, games with money segments and programs with referral settings', () => {
    const winner = toWinnerProps(
      WinnerRowSchema.parse({
        id: 'f0000000-0000-4000-8000-000000000001',
        organization_id: ORG,
        draw_id: DRAW_ROW.id,
        play_id: null,
        customer_id: 'c0000000-0000-4000-8000-000000000001',
        prize_id: 'a0000000-0000-4000-8000-000000000001',
        tier_no: 1,
        status: 'claimed',
        announced_at: '2026-11-15T14:30:00+00:00',
        claim_deadline: '2026-11-22T14:30:00+00:00',
        verified_at: null,
        verified_by: null,
        claim: { method: 'pickup', pickupAt: '2026-11-18T10:00:00Z', branchId: null },
        claimed_at: '2026-11-16T10:00:00+00:00',
        fulfilment: null,
        fulfilling_at: null,
        delivered_at: null,
        forfeited_at: null,
        forfeit_reason: null,
        photo_file_id: null,
        testimonial: null,
        photo_opt_in: false,
        version: 4,
      }),
    );
    expect(winner.claim).toEqual({
      method: 'pickup',
      pickupAt: '2026-11-18T10:00:00Z',
      branchId: null,
    });
    const config = toConfigProps(
      ConfigRowSchema.parse({
        campaign_id: '30000000-0000-4000-8000-000000000009',
        organization_id: ORG,
        game: 'spin_wheel',
        segments: [
          {
            label: '50 off',
            prizeId: null,
            voucherValue: { amount: '5000', currency: 'INR' },
            oddsBp: 10000,
          },
        ],
        budget_minor: 100000,
        spent_minor: '5000',
        currency: 'INR',
        plays_cap: null,
        plays_used: 1,
        is_active: true,
        config_version: 2,
      }),
    );
    expect(config.segments[0]?.voucherValue?.equals(Money.of(5000, 'INR'))).toBe(true);
    expect([config.spent.amount, config.version]).toEqual([5000n, 2]);
    const program = toProgramProps(
      ProgramRowSchema.parse({
        organization_id: ORG,
        earn_rate_bp: 100,
        visit_points: 5,
        min_spend_minor: 0,
        currency: 'INR',
        redeem_value_minor_per_point: 25,
        min_redeem_points: 10,
        tiers: [],
        expiry_months: null,
        void_policy: 'keep',
        referral: { enabled: true },
        is_active: true,
        version: 1,
      }),
    );
    expect(program.referral).toMatchObject({
      enabled: true,
      deviceReuseLimit: 2,
      velocityWindowDays: 30,
    });
  });

  it('reads the public draw page and the winners wall with cursors', async () => {
    const db = new RecordingSupabase({
      engagement_draw_public: {
        id: DRAW_ROW.id,
        organizationId: ORG,
        organizationName: 'Sharma Sweets',
        campaignId: DRAW_ROW.campaign_id,
        name: 'Diwali draw',
        description: null,
        status: 'completed',
        mode: 'manual',
        scheduledAt: '2026-11-15T14:30:00.000Z',
        entriesCloseAt: '2026-11-15T12:00:00.000Z',
        entropySource: 'draw_date',
        entropyValue: '2026-11-15',
        seedCommitmentHash: 'a'.repeat(64),
        committedEntryListHash: 'b'.repeat(64),
        entryListHash: 'c'.repeat(64),
        algorithmVersion: 'pravah-draw-v1',
        compliance: {
          terms: 'T&C',
          jurisdiction: 'IN',
          eligibleRegions: [],
          minimumAge: 18,
          freeEntryEnabled: false,
        },
        tiers: [],
        entryCount: 3,
        completedAt: '2026-11-15T14:31:00.000Z',
        winners: [{ rank: 1, tierNo: 1, maskedName: 'Asha K.' }],
      },
      public_winners: [],
    });
    const model = new SupabaseEngagementReadModel(db);
    const view = await model.drawPublic(asId(DRAW_ROW.id));
    expect(view.ok && [view.value?.entropy.value, view.value?.winners[0]?.maskedName]).toEqual([
      '2026-11-15',
      'Asha K.',
    ]);
    const bad = await model.winnersWall({
      campaignId: null,
      organizationId: null,
      limit: 10,
      cursor: 'not-a-cursor',
    });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('gateway adapters', () => {
  it('bridge platform-admin, customers and the proof file uploader', async () => {
    const recorded: unknown[] = [];
    const sink = new PlatformAdminRiskSignalSink({
      record: (signal) => {
        recorded.push(signal);
        return Promise.resolve(
          ok({
            id: 'r1',
            organizationId: signal.organizationId,
            kind: signal.kind,
            subjectType: signal.subjectType,
            subjectId: signal.subjectId,
            customerId: signal.customerId ?? null,
            score: signal.score,
            details: signal.details ?? {},
            source: signal.source,
            dedupeKey: signal.dedupeKey ?? null,
            status: 'open' as const,
            resolutionNote: null,
            resolvedBy: null,
            resolvedAt: null,
            createdAt: new Date(),
          }),
        );
      },
    });
    expect(
      (
        await sink.record({
          organizationId: asId(ORG),
          kind: 'referral',
          subjectType: 'referral',
          subjectId: 'x',
          customerId: null,
          score: 95,
          details: {},
          dedupeKey: 'referral:x',
        })
      ).ok,
    ).toBe(true);
    expect(recorded[0]).toMatchObject({ source: 'engagement', dedupeKey: 'referral:x' });
    const lookup = new PlatformAdminBlocklistLookup({
      match: (c) =>
        Promise.resolve(
          ok(
            c[0]?.value === 'bad'
              ? [{ entryId: 'e', kind: 'device', value: 'bad', reason: 'r', expiresAt: null }]
              : [],
          ),
        ),
    });
    expect(await lookup.isBlocked('device', 'bad')).toEqual({ ok: true, value: true });
    const directory = new CustomersModuleDirectory({
      customers: { findById: () => Promise.resolve(ok(null)) },
      facts: { read: () => Promise.resolve(ok(null)) },
      links: {
        listLinkedBusinesses: () =>
          Promise.resolve(
            ok([
              {
                organizationId: asId(ORG),
                organizationSlug: 's',
                organizationName: 'S',
                customerId: asId('c0000000-0000-4000-8000-000000000001'),
                linkedAt: new Date(),
              },
            ]),
          ),
      },
    });
    expect(await directory.customerForUser(asId(ORG), asId('u'))).toEqual({
      ok: true,
      value: 'c0000000-0000-4000-8000-000000000001',
    });
    expect(await directory.visitCount(asId(ORG), asId('c'))).toEqual({ ok: true, value: 0 });
    const uploads: string[] = [];
    const publisher = new DrawProofsTablePublisher(
      (_org, name) => (uploads.push(name), Promise.resolve(ok(asId<'FileId'>('f1')))),
    );
    const published = await publisher.publish(asId(ORG), PROOF);
    expect(published).toEqual({ ok: true, value: 'f1' });
    expect(uploads).toEqual([`draw-proof-${DRAW_ROW.id}.json`]);
    expect(await new DrawProofsTablePublisher().publish(asId(ORG), PROOF)).toEqual({
      ok: true,
      value: null,
    });
  });
});
