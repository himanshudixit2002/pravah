import { createClient } from '@supabase/supabase-js';
import { Money, asId, normalizePageRequest, unlimitedEntitlements } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Announcement } from '../../domain/announcement';
import { NO_FILTERS, decodeKeysetCursor, encodeKeysetCursor } from '../../domain/directory-query';
import { NO_PLAN_FLAGS } from '../../domain/directory-entry';
import { recomputeRating } from '../../domain/rating';
import { Storefront } from '../../domain/storefront';
import { anOffer } from '../../domain/testing/fixtures';
import { createSupabaseMarketplace } from '../factories';
import {
  InMemoryCustomerNameLookup,
  InMemoryPublicFileUrls,
  InMemoryPublishedProductSource,
} from '../in-memory';
import { FUNCTIONS, TABLES, asMarketplaceClientLike, mapSupabaseError } from './client';
import { SupabaseAnnouncementRepository } from './announcement-repository';
import { SupabaseRecentSearchRepository, SupabaseSitemapSource } from './customer-repositories';
import { SupabaseDirectoryReadModel, SupabaseDirectoryRepository } from './directory';
import { SupabaseFollowRepository } from './follow-repository';
import { SupabasePublicProductRepository } from './public-product-repository';
import { ScriptedClient, directoryRow } from './scripted-client';
import { PostgresSearchIndex } from './search-index';
import { SupabaseStorefrontRepository } from './storefront-repository';
import {
  SupabaseLiveCampaignReadModel,
  SupabaseRatingRepository,
  SupabaseTargetedMessageLog,
  SupabaseWinnerTicker,
} from './worker-repositories';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const USER = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001');
const NOW = new Date('2026-10-26T04:30:00.000Z');

const productRow = {
  product_id: '30000000-0000-4000-8000-000000000001',
  organization_id: ORG,
  slug: 'masala-chai',
  name: 'Masala Chai',
  description: null,
  product_type: 'product',
  unit: 'pcs',
  price_minor: 2000,
  mrp_minor: '2500',
  currency: 'INR',
  primary_image_file_id: null,
  image_file_ids: [],
  category_key: 'cafe',
  is_featured: true,
  collection_ids: [],
  tags: ['tea'],
  variants: [
    { id: 'v1', name: null, options: {}, priceMinor: '2000', mrpMinor: null, isDefault: true },
  ],
  rating_avg: 4.25,
  rating_count: 4,
  published_at: '2026-10-01T00:00:00+00:00',
  updated_at: '2026-10-02T00:00:00+00:00',
};

describe('real supabase-js client', () => {
  it('exposes every chain step the adapters use and wires the factory without network', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asMarketplaceClientLike(real);
    const table = like.from(TABLES.directory);
    for (const start of [
      table.select('*'),
      table.insert({}),
      table.update({}),
      table.upsert({}, { onConflict: 'x' }),
      table.delete(),
    ]) {
      expect(typeof start.then).toBe('function');
    }
    const chain = table
      .select('*')
      .eq('slug', 'x')
      .in('organization_id', [ORG])
      .is('tagline', null)
      .lte('joined_at', NOW.toISOString())
      .or('city.is.null')
      .order('slug', { ascending: false, nullsFirst: false })
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle().then).toBe('function');
    expect(typeof like.rpc(FUNCTIONS.search, {}).then).toBe('function');
    const { deps } = createSupabaseMarketplace({
      client: real,
      entitlements: unlimitedEntitlements,
      productSource: new InMemoryPublishedProductSource(),
      customerNames: new InMemoryCustomerNameLookup(),
      files: new InMemoryPublicFileUrls(),
    });
    expect(deps.search).toBeInstanceOf(PostgresSearchIndex);
    expect(deps.storefronts).toBeInstanceOf(SupabaseStorefrontRepository);
    expect(deps.follows).toBeInstanceOf(SupabaseFollowRepository);
  });
});

describe('error mapping', () => {
  it('maps leading codes, constraint codes and unknown failures', () => {
    expect(
      mapSupabaseError({ message: 'MARKETPLACE_SEGMENT_COOLDOWN: retry after 10:00' }).code,
    ).toBe('MARKETPLACE_SEGMENT_COOLDOWN');
    expect(
      mapSupabaseError({ message: 'CONFLICT: storefront version 2 does not match expected 1' })
        .code,
    ).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'dup', code: '23505' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'denied', code: '42501' }).code).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'who', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'fk', code: '23503' }).code).toBe('VALIDATION_FAILED');
    const unknown = mapSupabaseError({ message: 'boom', code: 'XX000' });
    expect([unknown.code, unknown.details]).toEqual([
      'UNEXPECTED',
      { message: 'boom', code: 'XX000' },
    ]);
  });
});

describe('directory adapters', () => {
  it('refreshes through the SQL function with plan flags and parses the public row', async () => {
    const client = new ScriptedClient().onRpc(FUNCTIONS.refreshBusiness, {
      data: directoryRow(),
      error: null,
    });
    const repo = new SupabaseDirectoryRepository(client);
    const entry = await repo.refresh(ORG, {
      plan: { priority: true, customTheme: false },
      verified: true,
    });
    expect(client.argsOf(FUNCTIONS.refreshBusiness)).toEqual({
      p_org: ORG,
      p_plan: { priority: true, customTheme: false },
      p_verified: true,
    });
    expect(entry.ok && entry.value).toMatchObject({
      slug: 'chai-point',
      ratingAverage: 4.5,
      location: { latitude: 18.52, longitude: 73.85 },
    });
    expect(entry.ok && entry.value?.social).toEqual({
      instagram: 'https://instagram.com/chaipoint',
    });
    expect(entry.ok && entry.value?.hours).toEqual({ mon: [{ open: '09:00', close: '21:00' }] });
    const stale = await new SupabaseDirectoryRepository(
      new ScriptedClient().onRpc(FUNCTIONS.refreshStale, { data: 3, error: null }),
    ).refreshStale(50);
    expect(stale).toEqual({ ok: true, value: 3 });
    const bad = await new SupabaseDirectoryRepository(
      new ScriptedClient().onRpc(FUNCTIONS.refreshBusiness, { data: { slug: 1 }, error: null }),
    ).refresh(ORG);
    expect(!bad.ok && bad.error.code).toBe('ROW_SHAPE_INVALID');
  });

  it('lists with filter arguments, asks for one extra row and builds the next cursor', async () => {
    const rows = [1, 2, 3].map((n) => ({
      entry: directoryRow({
        organization_id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`,
        slug: `shop-${n}`,
      }),
      distance_km: n * 1.5,
      sort_num: n * 1.5,
      sort_text: null,
    }));
    const client = new ScriptedClient().onRpc(FUNCTIONS.listDirectory, { data: rows, error: null });
    const read = new SupabaseDirectoryReadModel(client);
    const cursor = encodeKeysetCursor({ n: 0.5, t: null, id: 'x' });
    const page = await read.list({
      filters: {
        ...NO_FILTERS,
        categories: ['cafe'],
        near: { point: { latitude: 1, longitude: 2 }, radiusKm: 5 },
        openNow: true,
      },
      sort: 'distance',
      page: normalizePageRequest({ limit: 2, cursor }),
    });
    expect(client.argsOf(FUNCTIONS.listDirectory)).toMatchObject({
      p_lat: 1,
      p_lng: 2,
      p_radius_km: 5,
      p_categories: ['cafe'],
      p_open_now: true,
      p_sort: 'distance',
      p_limit: 3,
      p_cursor: { n: 0.5, t: null, id: 'x' },
    });
    expect(page.ok && page.value.items.map((h) => [h.entry.slug, h.distanceKm])).toEqual([
      ['shop-1', 1.5],
      ['shop-2', 3],
    ]);
    expect(page.ok && decodeKeysetCursor(page.value.nextCursor ?? undefined)).toEqual({
      n: 3,
      t: null,
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
    });
  });

  it('reads by slug and ids (listed only), and counts categories', async () => {
    const client = new ScriptedClient()
      .onTable(TABLES.directory, {
        data: [
          directoryRow({ organization_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }),
          directoryRow(),
        ],
        error: null,
      })
      .onRpc(FUNCTIONS.categoryCounts, { data: { cafe: 2 }, error: null });
    const read = new SupabaseDirectoryReadModel(client);
    const byIds = await read.findByIds([ORG]);
    expect(byIds.ok && byIds.value.map((e) => e.organizationId)).toEqual([ORG]);
    expect(client.last(TABLES.directory)?.steps).toContainEqual(['eq', 'is_listed', true]);
    const counts = await read.categoryCounts(new Map([['cafe', ['cafe']]]));
    expect(client.argsOf(FUNCTIONS.categoryCounts)).toEqual({ p_groups: { cafe: ['cafe'] } });
    expect(counts.ok && counts.value.get('cafe')).toBe(2);
  });
});

describe('storefront and product adapters', () => {
  it('saves settings as snake_case minor units and parses stored rows with defaults', async () => {
    const stored = {
      organization_id: ORG,
      theme_preset: 'calm',
      hero: {},
      story: null,
      gallery_file_ids: [],
      social: {},
      contact: {},
      hours: {},
      holidays: [],
      service_areas: [],
      delivery: { deliveryFeeMinor: 4000, currency: 'INR' },
      ordering_mode: 'enquiry',
      is_published: true,
      seo: {},
      version: 1,
      created_at: '2026-10-26T04:30:00+00:00',
      updated_at: '2026-10-26T04:30:00+00:00',
    };
    const client = new ScriptedClient().onRpc(FUNCTIONS.saveStorefront, {
      data: stored,
      error: null,
    });
    const repo = new SupabaseStorefrontRepository(client);
    const draft = Storefront.initial(ORG, NOW);
    draft.update(
      { delivery: { ...draft.props.delivery, deliveryFee: Money.of(4000, 'INR') } },
      NOW,
    );
    const saved = await repo.save(draft, 0, NO_PLAN_FLAGS);
    const args = client.argsOf(FUNCTIONS.saveStorefront);
    expect(args).toMatchObject({
      p_org: ORG,
      p_expected_version: 0,
      p_plan: { priority: false, customTheme: false },
    });
    expect((args?.p_settings as Record<string, unknown>).delivery).toMatchObject({
      deliveryFeeMinor: '4000',
      currency: 'INR',
    });
    expect(saved.ok && saved.value.props.delivery.deliveryFee.equals(Money.of(4000, 'INR'))).toBe(
      true,
    );
    expect(saved.ok && saved.value.props.hero).toEqual({
      title: null,
      subtitle: null,
      imageFileId: null,
      ctaLabel: null,
    });
    const conflict = await new SupabaseStorefrontRepository(
      new ScriptedClient().onRpc(FUNCTIONS.saveStorefront, {
        data: null,
        error: { message: 'CONFLICT: stale' },
      }),
    ).save(draft, 0, NO_PLAN_FLAGS);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
  });

  it('upserts product copies without rating columns and parses bigint minor units', async () => {
    const client = new ScriptedClient().onTable(TABLES.products, { data: productRow, error: null });
    const repo = new SupabasePublicProductRepository(client);
    const found = await repo.find(ORG, asId<'ProductId'>(productRow.product_id));
    expect(found.ok && found.value?.price.equals(Money.of(2000, 'INR'))).toBe(true);
    expect(found.ok && found.value?.mrp?.equals(Money.of(2500, 'INR'))).toBe(true);
    if (!found.ok || found.value === null) throw new Error('product row');
    await repo.upsert(found.value);
    const upsert = client.last(TABLES.products)?.steps[0];
    expect(upsert?.[0]).toBe('upsert');
    expect(upsert?.[1]).not.toHaveProperty('rating_avg');
    expect(upsert?.[2]).toEqual({ onConflict: 'product_id' });
  });
});

describe('search and follow adapters', () => {
  it('indexes by (kind, ref_id), maps hits and suggestions', async () => {
    const hit = {
      kind: 'business',
      ref_id: ORG,
      organization_id: ORG,
      title: 'Chai Point',
      body: '',
      tags: [],
      slug: 'chai-point',
      category_key: 'cafe',
      latitude: null,
      longitude: null,
      updated_at: '2026-10-26T04:30:00+00:00',
      business_slug: 'chai-point',
      business_name: 'Chai Point',
      score: 0.9,
      distance_km: null,
      sort_num: 0.9,
      sort_text: null,
      row_key: `business:${ORG}`,
    };
    const client = new ScriptedClient()
      .onRpc(FUNCTIONS.search, { data: [hit], error: null })
      .onRpc(FUNCTIONS.suggest, {
        data: [
          {
            kind: 'product',
            ref_id: ORG,
            organization_id: ORG,
            title: 'Chai',
            business_slug: 'chai-point',
            slug: 'chai',
          },
        ],
        error: null,
      });
    const index = new PostgresSearchIndex(client);
    const page = await index.search({
      query: 'chai poin',
      kinds: ['business'],
      filters: NO_FILTERS,
      sort: 'relevance',
      page: normalizePageRequest({ limit: 5 }),
    });
    expect(client.argsOf(FUNCTIONS.search)).toMatchObject({
      p_query: 'chai poin',
      p_kinds: ['business'],
      p_limit: 6,
      p_cursor: null,
    });
    expect(page.ok && page.value.items[0]).toMatchObject({
      score: 0.9,
      businessSlug: 'chai-point',
      document: { title: 'Chai Point' },
    });
    const suggestions = await index.suggest('cha', 5);
    expect(suggestions.ok && suggestions.value[0]?.slug).toBe('chai');
    await index.remove('offer', ORG);
    expect(client.last(TABLES.documents)?.steps).toEqual([
      ['delete'],
      ['eq', 'kind', 'offer'],
      ['eq', 'ref_id', ORG],
    ]);
  });

  it('follows through the functions and pages follows by time with an or-filter', async () => {
    const client = new ScriptedClient()
      .onRpc(FUNCTIONS.follow, { data: true, error: null })
      .onRpc(FUNCTIONS.followerUserIds, { data: [USER], error: null })
      .onTable(TABLES.follows, {
        data: [{ organization_id: ORG, created_at: '2026-10-26T04:30:00.000+00:00' }],
        error: null,
      });
    const repo = new SupabaseFollowRepository(client);
    expect(await repo.follow(USER, ORG, NOW)).toEqual({ ok: true, value: true });
    expect(client.argsOf(FUNCTIONS.follow)).toEqual({ p_org: ORG, p_correlation_id: null });
    const cursor = encodeKeysetCursor({ n: NOW.getTime(), t: null, id: ORG });
    await repo.listForUser(USER, normalizePageRequest({ limit: 5, cursor }));
    expect(client.last(TABLES.follows)?.steps).toContainEqual([
      'or',
      `created_at.lt."${NOW.toISOString()}",and(created_at.eq."${NOW.toISOString()}",organization_id.gt."${ORG}")`,
    ]);
    expect(await repo.followerUserIds(ORG)).toEqual({ ok: true, value: [USER] });
  });
});

describe('announcements and worker read models', () => {
  const announcementRow = {
    id: '60000000-0000-4000-8000-000000000001',
    organization_id: ORG,
    title: 'Diwali',
    body: 'Sale',
    media_file_ids: [],
    audience: 'followers',
    segment_id: null,
    status: 'published',
    scheduled_for: null,
    published_at: '2026-10-26T04:30:00+00:00',
    delivery_summary: {
      candidates: 1,
      recipients: 1,
      skippedNoConsent: 0,
      skippedNotLinked: 0,
      skippedCapped: 0,
    },
    version: 2,
    created_at: '2026-10-26T04:00:00+00:00',
    updated_at: '2026-10-26T04:30:00+00:00',
    created_by: null,
  };

  it('publishes through the SQL function and reports a missing row on save as a conflict', async () => {
    const client = new ScriptedClient()
      .onRpc(FUNCTIONS.publishAnnouncement, { data: announcementRow, error: null })
      .onTable(TABLES.announcements, { data: null, error: null });
    const repo = new SupabaseAnnouncementRepository(client);
    const created = Announcement.create({
      id: asId(announcementRow.id),
      organizationId: ORG,
      title: 'Diwali',
      body: 'Sale',
      audience: 'followers',
      createdBy: null,
      now: NOW,
    });
    if (!created.ok) throw new Error('fixture');
    const published = await repo.publish(created.value);
    expect(client.argsOf(FUNCTIONS.publishAnnouncement)).toEqual({
      p_announcement_id: announcementRow.id,
      p_expected_version: 1,
      p_correlation_id: null,
    });
    expect(published.ok && published.value.props.delivery?.recipients).toBe(1);
    const saved = await repo.save(created.value);
    expect(!saved.ok && saved.error.code).toBe('CONFLICT');
    const update = client.last(TABLES.announcements)?.steps[0];
    expect(update?.[1]).not.toHaveProperty('id');
    expect(update?.[1]).not.toHaveProperty('published_at');
  });

  it('reads live offers with the time filter, ends offers and records grants', async () => {
    const offerRow = {
      campaign_id: anOffer().campaignId,
      organization_id: ORG,
      title: 'Hot deal',
      summary: null,
      type: 'campaign',
      starts_at: '2026-10-20T00:00:00+00:00',
      ends_at: null,
      is_active: true,
      end_reason: null,
      recent_grants: 5,
      updated_at: '2026-10-26T04:30:00+00:00',
    };
    const client = new ScriptedClient()
      .onTable(TABLES.offers, { data: [offerRow], error: null })
      .onRpc(FUNCTIONS.endOffer, { data: null, error: null });
    const offers = new SupabaseLiveCampaignReadModel(client);
    const live = await offers.listLive(NOW, { organizationId: ORG, limit: 5 });
    expect(live.ok && live.value[0]).toMatchObject({ title: 'Hot deal', recentGrants: 5 });
    expect(client.last(TABLES.offers)?.steps).toContainEqual([
      'or',
      `ends_at.is.null,ends_at.gt."${NOW.toISOString()}"`,
    ]);
    expect(await offers.end(ORG, anOffer().campaignId, 'manual', NOW)).toEqual({
      ok: true,
      value: null,
    });
    await offers.recordGrant(
      ORG,
      anOffer().campaignId,
      '10000000-0000-4000-8000-000000000001',
      NOW,
    );
    expect(client.argsOf(FUNCTIONS.recordGrant)).toMatchObject({
      p_event_id: '10000000-0000-4000-8000-000000000001',
    });
  });

  it('records winners idempotently, applies and reads ratings, recipients, searches and sitemap rows', async () => {
    const client = new ScriptedClient()
      .onTable(TABLES.ratings, { data: null, error: null })
      .onRpc(FUNCTIONS.applyRating, { data: true, error: null })
      .onRpc(FUNCTIONS.segmentRecipients, { data: [USER], error: null })
      .onRpc(FUNCTIONS.foldCustomers, { data: 2, error: null })
      .onRpc(FUNCTIONS.sitemap, {
        data: [
          {
            business_slug: 'chai-point',
            slug: 'chai-point',
            updated_at: '2026-10-26T04:30:00+00:00',
            row_id: ORG,
            sort_num: 1,
          },
        ],
        error: null,
      });
    await new SupabaseWinnerTicker(client).record({
      winnerId: asId('20000000-0000-4000-8000-000000000001'),
      organizationId: ORG,
      drawId: asId('20000000-0000-4000-8000-000000000002'),
      maskedName: 'Rahul S.',
      prizeName: 'Gold coin',
      announcedAt: NOW,
    });
    expect(client.last(TABLES.winners)?.steps[0]?.[2]).toEqual({
      onConflict: 'winner_id',
      ignoreDuplicates: true,
    });
    const ratings = new SupabaseRatingRepository(client);
    const rated = await ratings.apply({
      organizationId: ORG,
      subjectType: 'business',
      subjectId: ORG,
      aggregate: recomputeRating([5, 4, 4]),
      changedAt: NOW,
    });
    expect(rated.ok).toBe(true);
    expect(client.argsOf(FUNCTIONS.applyRating)).toEqual({
      p_org: ORG,
      p_subject_type: 'business',
      p_subject_id: ORG,
      p_count: 3,
      p_average: 4.33,
      p_histogram: { '1': 0, '2': 0, '3': 0, '4': 2, '5': 1 },
      p_changed_at: NOW.toISOString(),
    });
    await ratings.apply({
      organizationId: ORG,
      subjectType: 'product',
      subjectId: '30000000-0000-4000-8000-000000000001',
      aggregate: recomputeRating([]),
      changedAt: NOW,
    });
    expect(client.argsOf(FUNCTIONS.applyRating)).toMatchObject({ p_count: 0, p_average: null });
    const rating = await ratings.businessRating(ORG);
    expect(rating.ok && rating.value.count).toBe(0);
    const log = new SupabaseTargetedMessageLog(client);
    expect(await log.latestRecipients(ORG, 'seg')).toEqual({ ok: true, value: [USER] });
    expect(await log.fold(ORG, asId('c1'), [asId('c2')])).toEqual({ ok: true, value: 2 });
    await new SupabaseRecentSearchRepository(client).record(USER, 'chai', NOW);
    expect(client.argsOf(FUNCTIONS.recordSearch)).toEqual({ p_query: 'chai' });
    const sitemap = await new SupabaseSitemapSource(client).rows(
      'businesses',
      NOW,
      normalizePageRequest({ limit: 1 }),
    );
    expect(sitemap.ok && sitemap.value.items[0]?.businessSlug).toBe('chai-point');
    expect(sitemap.ok && sitemap.value.nextCursor).toBeNull();
  });
});
