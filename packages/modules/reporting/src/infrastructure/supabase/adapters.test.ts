import { createClient } from '@supabase/supabase-js';
import { SequentialIdGenerator, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CALENDAR } from '../../domain/calendar';
import { campaignChange } from '../../domain/campaigns';
import { unsafeLocalDate } from '../../domain/local-date';
import { ORGANIZATION_SCOPE } from '../../domain/read-models';
import { ReportExport } from '../../domain/report-export';
import { DEFAULT_LAYOUT } from '../../domain/widget-layout';
import { aPayment, anInvoice } from '../../domain/testing/fixtures';
import { createSupabaseReporting } from '../factories';
import { InMemoryReportFileStore, MockReportDelivery } from '../in-memory';
import { asClientLike, mapPostgrestError } from './client';
import { SupabaseDashboardReadModel } from './dashboard-read-model';
import { FakeSupabaseClient } from './fake-client';
import { branchParam } from './mappers';
import {
  PROJECTION_RPC,
  SupabaseGrowthProjectionStore,
  SupabaseMaintenance,
  SupabaseSalesProjectionStore,
} from './projection-stores';
import { SupabasePlanPricing, SupabasePlatformReadModel, SupabaseSearchIndex } from './queries';
import {
  SupabaseReportExportRepository,
  SupabaseReportScheduleRepository,
} from './job-repositories';
import { SupabaseWidgetLayoutRepository } from './repositories';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const EVENT = '00000000-0000-4000-8000-0000000000e1';
const day = unsafeLocalDate;

describe('projection stores', () => {
  it('send snake_case payloads with string amounts and read the outcome', async () => {
    const fake = new FakeSupabaseClient(() => ({ data: 'applied', error: null }));
    const store = new SupabaseSalesProjectionStore(fake);
    expect(await store.applyInvoiceIssued(EVENT, anInvoice())).toEqual({
      ok: true,
      value: 'applied',
    });
    expect(fake.last()).toMatchObject({
      kind: 'rpc',
      target: PROJECTION_RPC.invoiceIssued,
      args: {
        p_event_id: EVENT,
        p_fact: {
          organization_id: ORG,
          day: '2026-10-20',
          total_minor: '118000',
          lines: [
            {
              quantity_scaled: '2000',
              revenue_minor: '118000',
              variant_id: expect.any(String) as string,
            },
          ],
        },
      },
    });
    fake.respond(() => ({ data: 'duplicate', error: null }));
    expect(await store.applySalesAdjustment(EVENT, aPayment())).toEqual({
      ok: true,
      value: 'duplicate',
    });
    expect(fake.last()?.args).toMatchObject({
      p_adjustment: { kind: 'payment', amount_minor: '50000', method: 'upi' },
    });
  });

  it('map SQL errors to domain errors', async () => {
    const fake = new FakeSupabaseClient(() => ({
      data: null,
      error: {
        message: 'REPORTING_CURRENCY_MISMATCH: USD on 2026-10-20 already holds another currency',
        code: 'P0001',
      },
    }));
    const result = await new SupabaseSalesProjectionStore(fake).applyInvoiceVoided(
      EVENT,
      ORG,
      'inv',
    );
    expect(!result.ok && result.error.code).toBe('REPORTING_CURRENCY_MISMATCH');
    expect(
      mapPostgrestError({ message: 'permission denied for function', code: '42501' }).code,
    ).toBe('FORBIDDEN');
    expect(mapPostgrestError({ message: 'UNAUTHENTICATED', code: '28000' }).code).toBe(
      'UNAUTHENTICATED',
    );
    expect(mapPostgrestError({ message: 'duplicate key', code: '23505' }).code).toBe('CONFLICT');
    expect(mapPostgrestError({ message: 'boom' }).code).toBe('UNEXPECTED');
  });

  it('send campaign changes with column names and the refresh report back', async () => {
    const fake = new FakeSupabaseClient(() => ({ data: 'applied', error: null }));
    await new SupabaseGrowthProjectionStore(fake).applyCampaign(
      EVENT,
      campaignChange(
        { organizationId: ORG, campaignId: 'c', at: new Date('2026-10-10T00:00:00Z') },
        {
          increments: { redeemed: 1, couponRedemptions: 2 },
          rewardCost: 500n,
          branch: { key: 'none', performance: { redeemed: 1, rewardCost: 500n } },
        },
      ),
    );
    expect(fake.last()?.args).toMatchObject({
      p_change: {
        increments: { redeemed: 1, coupon_redemptions: 2 },
        reward_cost_minor: '500',
        branch: { key: 'none', redeemed: 1, reward_cost_minor: '500' },
        status: null,
      },
    });
    fake.respond(() => ({
      data: {
        day: '2026-10-26',
        aging_snapshots: 2,
        campaigns_refreshed: 1,
        pruned_stock_deltas: 0,
      },
      error: null,
    }));
    const report = await new SupabaseMaintenance(fake).refresh(day('2026-10-26'));
    expect(report).toEqual({
      ok: true,
      value: { day: '2026-10-26', agingSnapshots: 2, campaignsRefreshed: 1, prunedStockDeltas: 0 },
    });
    fake.respond(() => ({ data: 3, error: null }));
    expect(await new SupabaseMaintenance(fake).snapshotAging(day('2026-10-26'))).toEqual({
      ok: true,
      value: 3,
    });
  });
});

describe('dashboard read model', () => {
  const sales = (total: string) => ({
    invoice_count: 2,
    subtotal_minor: '100000',
    discount_minor: '0',
    tax_minor: '18000',
    total_minor: total,
    credit_notes_minor: '0',
    credit_notes_taxable_minor: '0',
    collected_minor: '5000',
    refunds_minor: '0',
    order_count: 1,
    order_value_minor: '2500',
  });

  it('parses the KPI totals, costs and series of reporting_kpis', async () => {
    const fake = new FakeSupabaseClient(() => ({
      data: {
        currency: 'INR',
        current: {
          ...sales('118000'),
          costs: {
            expenses_minor: '10',
            expense_tax_minor: '0',
            bill_expenses_minor: '0',
            purchases_minor: '0',
            cogs_minor: '40',
            promo_cost_minor: '0',
          },
          new_customers: 3,
        },
        previous: { ...sales('59000'), costs: null, new_customers: null },
        series: [
          {
            day: '2026-10-26',
            net_sales_minor: '118000',
            collected_minor: '5000',
            invoice_count: 2,
          },
        ],
      },
      error: null,
    }));
    const model = new SupabaseDashboardReadModel(fake, DEFAULT_CALENDAR);
    const result = await model.kpiTotals({
      organizationId: ORG,
      scope: { kind: 'branches', branchIds: [asId('b')], includeUnassigned: false },
      current: { from: day('2026-10-20'), to: day('2026-10-26') },
      previous: { from: day('2026-10-13'), to: day('2026-10-19') },
    });
    expect(fake.last()?.args).toMatchObject({
      p_org: ORG,
      p_branch: 'b',
      p_prev_from: '2026-10-13',
    });
    expect(result.ok && result.value.current).toMatchObject({
      costs: { cogs: 40n },
      newCustomers: 3,
      sales: { total: 118000n, orderValue: 2500n },
    });
    expect(result.ok && result.value.previous).toMatchObject({ costs: null, newCustomers: null });
    expect(result.ok && result.value.series).toEqual([
      { day: '2026-10-26', netSales: 118000n, collected: 5000n, invoiceCount: 2 },
    ]);
  });

  it('reads lists through the tables with the expected filters', async () => {
    const fake = new FakeSupabaseClient((call) => {
      if (call.target === 'rm_low_stock') {
        return {
          data: [
            {
              organization_id: ORG,
              location_id: '00000000-0000-4000-8000-00000000000b',
              product_id: '00000000-0000-4000-8000-00000000000a',
              variant_id: null,
              on_hand_scaled: 0,
              reorder_scaled: 5000,
              unit: 'pcs',
              alerted_at: '2026-10-25T06:30:00+00:00',
              adjustment_scaled: 0,
            },
          ],
          error: null,
        };
      }
      if (call.target === 'rm_receivables') {
        return {
          data: {
            organization_id: ORG,
            kind: 'receivable',
            snapshot_date: '2026-10-26',
            currency: 'INR',
            total_minor: 9,
            bucket_0_30_minor: 9,
            bucket_31_60_minor: 0,
            bucket_61_90_minor: 0,
            bucket_90_plus_minor: 0,
            document_count: 1,
          },
          error: null,
        };
      }
      return { data: [], error: null };
    });
    const model = new SupabaseDashboardReadModel(fake, DEFAULT_CALENDAR);
    const low = await model.lowStock(ORG, ORGANIZATION_SCOPE, 5);
    expect(low.ok && low.value[0]?.reorderScaled).toBe(5000n);
    expect(fake.last()?.steps.map((s) => s.op)).toEqual([
      'select',
      'eq',
      'eq',
      'order',
      'order',
      'limit',
    ]);
    const aging = await model.latestAging(ORG, 'receivable', day('2026-10-26'), 'INR');
    expect(aging.ok && aging.value).toMatchObject({ total: 9n, buckets: { '0_30': 9n } });
    expect(await model.upcomingDraws(ORG, new Date('2026-10-26T00:00:00Z'), 3)).toEqual({
      ok: true,
      value: [],
    });
    expect(await model.campaigns(ORG, ['active'], 3)).toEqual({ ok: true, value: [] });
  });

  it('hides another organization’s campaign and rejects malformed rows', async () => {
    const fake = new FakeSupabaseClient(() => ({
      data: { campaign_id: 'not-a-uuid' },
      error: null,
    }));
    const model = new SupabaseDashboardReadModel(fake, DEFAULT_CALENDAR);
    const malformed = await model.campaignAnalytics(ORG, 'x');
    expect(!malformed.ok && malformed.error.code).toBe('ROW_SHAPE_INVALID');
    fake.respond(() => ({ data: null, error: null }));
    expect(await model.campaignAnalytics(ORG, 'x')).toEqual({ ok: true, value: null });
    const ranking = await model.topProducts(
      ORG,
      ORGANIZATION_SCOPE,
      { from: day('2026-10-01'), to: day('2026-10-26') },
      5,
    );
    expect(ranking).toEqual({ ok: true, value: { items: [], total: 0n } });
  });
});

describe('platform, search and pricing', () => {
  it('fills missing platform days and converts plan prices', async () => {
    const fake = new FakeSupabaseClient((call) =>
      call.target === 'reporting_platform_analytics'
        ? {
            data: {
              days: [],
              active_organizations: 2,
              current_mrr_minor: '99900',
              paying_subscriptions: 1,
            },
            error: null,
          }
        : call.target === 'reporting_plan_price'
          ? {
              data: { plan_code: 'growth', cycle: 'year', amount_minor: '999000', currency: 'INR' },
              error: null,
            }
          : {
              data: [
                {
                  kind: 'customer',
                  id: '00000000-0000-4000-8000-0000000000c1',
                  title: 'Rahul',
                  subtitle: null,
                  score: 0.5,
                },
              ],
              error: null,
            },
    );
    const analytics = await new SupabasePlatformReadModel(fake).analytics({
      from: day('2026-10-25'),
      to: day('2026-10-26'),
    });
    expect(analytics.ok && analytics.value.days.map((d) => [d.day, d.signups])).toEqual([
      ['2026-10-25', 0],
      ['2026-10-26', 0],
    ]);
    expect(analytics.ok && analytics.value.currentMrr).toBe(99900n);
    const price = await new SupabasePlanPricing(fake).priceOf(ORG, 'growth');
    expect(price.ok && price.value?.amount.amount).toBe(999000n);
    const hits = await new SupabaseSearchIndex(fake).search(ORG, 'rahul', ['customer'], 5);
    expect(hits.ok && hits.value[0]?.title).toBe('Rahul');
    expect(fake.last()?.args).toEqual({
      p_org: ORG,
      p_q: 'rahul',
      p_kinds: ['customer'],
      p_limit: 5,
    });
  });
});

describe('repositories', () => {
  const layoutRow = (version: number) => ({
    user_id: USER,
    organization_id: ORG,
    layout: DEFAULT_LAYOUT,
    version,
    updated_at: '2026-10-26T06:30:00+00:00',
  });

  it('inserts the first layout and updates later ones under the expected version', async () => {
    const fake = new FakeSupabaseClient(() => ({ data: layoutRow(1), error: null }));
    const repo = new SupabaseWidgetLayoutRepository(fake);
    expect((await repo.save(USER, ORG, DEFAULT_LAYOUT, 0)).ok).toBe(true);
    expect(fake.last()?.steps.map((s) => s.op)).toEqual(['insert', 'select', 'maybeSingle']);
    fake.respond(() => ({ data: null, error: null }));
    const stale = await repo.save(USER, ORG, DEFAULT_LAYOUT, 4);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    expect(fake.last()?.steps.map((s) => `${s.op}:${String(s.args[0])}`)).toContain('eq:version');
  });

  it('claims due schedules through the lease function, ordered by slot', async () => {
    const row = (id: string, next: string) => ({
      id,
      organization_id: ORG,
      report_id: 'sales.daily-summary',
      name: 'Daily',
      params: {},
      format: 'csv',
      cadence: 'daily',
      hour: 8,
      minute: 0,
      day_of_week: null,
      day_of_month: null,
      time_zone: 'Asia/Kolkata',
      recipients: ['ca@example.com'],
      next_run_at: next,
      last_run_at: null,
      last_status: null,
      last_error: null,
      is_active: true,
      version: 1,
      created_by: USER,
      created_at: '2026-10-20T00:00:00+00:00',
      updated_at: '2026-10-20T00:00:00+00:00',
    });
    const fake = new FakeSupabaseClient(() => ({
      data: [
        row('00000000-0000-4000-8000-0000000000a2', '2026-10-26T03:00:00+00:00'),
        row('00000000-0000-4000-8000-0000000000a1', '2026-10-26T02:30:00+00:00'),
      ],
      error: null,
    }));
    const claimed = await new SupabaseReportScheduleRepository(fake).claimDue(
      new Date('2026-10-26T06:30:00Z'),
      10,
    );
    expect(claimed.ok && claimed.value.map((s) => s.props.id.slice(-2))).toEqual(['a1', 'a2']);
    expect(fake.last()).toMatchObject({ kind: 'rpc', target: 'reporting_claim_due_schedules' });
  });

  it('writes export progress back to the job row', async () => {
    const job = ReportExport.request({
      id: asId('00000000-0000-4000-8000-0000000000f1'),
      organizationId: ORG,
      reportId: 'sales.daily-summary',
      params: {},
      format: 'csv',
      requestedBy: USER,
      now: new Date('2026-10-26T06:30:00Z'),
    });
    const fake = new FakeSupabaseClient(() => ({
      data: {
        id: job.props.id,
        organization_id: ORG,
        report_id: 'sales.daily-summary',
        params: {},
        format: 'csv',
        status: 'pending',
        file_id: null,
        row_count: null,
        error: null,
        requested_by: USER,
        created_at: '2026-10-26T06:30:00+00:00',
        completed_at: null,
      },
      error: null,
    }));
    const created = await new SupabaseReportExportRepository(fake).create(job);
    expect(created.ok && created.value.props.status).toBe('pending');
    expect(fake.last()?.steps[0]).toMatchObject({
      op: 'insert',
      args: [expect.objectContaining({ requested_by: USER, status: 'pending' }) as unknown],
    });
  });
});

describe('composition', () => {
  it('accepts a real supabase-js client', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asClientLike(real);
    expect(
      typeof like.from('rm_daily_sales').select('*').eq('organization_id', ORG).maybeSingle,
    ).toBe('function');
    expect(typeof like.rpc('reporting_kpis', {}).then).toBe('function');
    const { module, deps } = createSupabaseReporting({
      supabase: real,
      files: new InMemoryReportFileStore(new SequentialIdGenerator()),
      delivery: new MockReportDelivery(),
    });
    expect(deps.renderers.map((r) => r.format)).toEqual(['csv']);
    expect(deps.cashPosition).toBeNull();
    expect(module.handlers).toHaveLength(33);
    expect(branchParam(ORGANIZATION_SCOPE)).toBeNull();
    expect(
      branchParam({ kind: 'branches', branchIds: [asId('b')], includeUnassigned: true }),
    ).toBeNull();
  });
});
