import { createClient } from '@supabase/supabase-js';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Reply } from '../../domain/reply';
import { Review } from '../../domain/review';
import { FIXTURE, newReview } from '../../domain/testing/fixtures';
import { createSupabaseReviews } from '../factories';
import { InMemoryReviewReporter, InMemoryReviewsStore } from '../in-memory';
import { InMemoryCustomerLinkLookup, InMemoryReviewerInvoiceLookup } from '../in-memory/lookups';
import { FUNCTIONS, TABLES, asSupabaseLike } from './client';
import { mapSupabaseError } from './errors';
import { SupabaseReviewPhotoVerifier, SupabaseReviewSubjectDirectory } from './lookups';
import { outboxAppendedBySql } from './publisher';
import { SupabaseReviewReadModel } from './read-model';
import { SupabaseReplyRepository } from './reply-repository';
import { SupabaseReviewRepository } from './review-repository';
import { ScriptedSupabase } from './scripted-client';
import { SupabaseRatingAggregateRepository } from './aggregate-repository';
import { SupabaseHelpfulVoteRepository } from './vote-repository';
import { publicRow, recordRow, replyRow, reviewRow } from './rows.test';

describe('SupabaseReviewRepository', () => {
  it('reads through RLS and maps the row', async () => {
    const client = new ScriptedSupabase(() => ({ data: reviewRow() }));
    const repo = new SupabaseReviewRepository(client);
    const found = await repo.findById(FIXTURE.review1);
    expect(found.ok && found.value?.props).toMatchObject({ id: FIXTURE.review1, rating: 4 });
    expect(client.last()).toMatchObject({ kind: 'from', target: TABLES.reviews });
    expect(client.last()?.ops.map((o) => o.op)).toEqual(['select', 'eq', 'maybeSingle']);
    await repo.findLiveByAuthor(FIXTURE.author, {
      subjectType: 'product',
      subjectId: FIXTURE.productA.toUpperCase(),
    });
    expect(client.last()?.ops).toEqual([
      { op: 'select', args: ['*'] },
      { op: 'eq', args: ['user_id', FIXTURE.author] },
      { op: 'eq', args: ['subject_type', 'product'] },
      { op: 'eq', args: ['subject_id', FIXTURE.productA] },
      { op: 'neq', args: ['status', 'removed'] },
      { op: 'limit', args: [1] },
      { op: 'maybeSingle', args: [] },
    ]);
  });

  it('writes through the SQL functions and returns what they stored', async () => {
    const client = new ScriptedSupabase((call) =>
      call.target === FUNCTIONS.foldMergedCustomers
        ? { data: 2 }
        : { data: reviewRow({ verified_purchase: true, customer_id: FIXTURE.customer }) },
    );
    const repo = new SupabaseReviewRepository(client);
    const review = Review.post(newReview({ purchase: null }));
    const created = await repo.create(review);
    expect(created.ok && created.value.props).toMatchObject({
      verifiedPurchase: true,
      customerId: FIXTURE.customer,
    });
    expect(client.last()).toMatchObject({
      kind: 'rpc',
      target: FUNCTIONS.post,
      args: {
        p_id: FIXTURE.review1,
        p_subject_type: 'business',
        p_subject_id: FIXTURE.orgA,
        p_rating: 4,
        p_title: 'Lovely chai',
        p_body: 'Strong, fresh and served quickly.',
        p_photo_file_ids: [],
        p_invoice_id: null,
      },
    });
    review.edit({ rating: 5 }, FIXTURE.postedAt);
    await repo.saveEdit(review, 1);
    expect(client.last()).toMatchObject({
      target: FUNCTIONS.edit,
      args: { p_review_id: FIXTURE.review1, p_expected_version: 1, p_rating: 5 },
    });
    await repo.saveAuthorRemoval(review);
    expect(client.last()).toMatchObject({
      target: FUNCTIONS.deleteOwn,
      args: { p_review_id: FIXTURE.review1 },
    });
    const moderated = Review.post(newReview());
    for (const [action, status] of [
      ['hidden', 'hidden'],
      ['approved', 'approved'],
      ['removed', 'removed'],
    ] as const) {
      moderated.moderate(action, 'why', 'admin-1', FIXTURE.postedAt);
      await repo.saveModeration(moderated);
      expect(client.last()).toMatchObject({
        target: FUNCTIONS.applyModeration,
        args: {
          p_action: status,
          p_organization_id: FIXTURE.orgA,
          p_reason: 'why',
          p_moderated_by: 'admin-1',
        },
      });
    }
    expect(
      await repo.reassignCustomers(FIXTURE.orgA, FIXTURE.customer, [
        asId<'CustomerId'>(FIXTURE.invoice),
      ]),
    ).toEqual({ ok: true, value: 2 });
  });

  it('maps SQL errors onto domain errors', async () => {
    const repo = new SupabaseReviewRepository(
      new ScriptedSupabase(() => ({
        error: { message: 'REVIEW_INVOICE_NOT_ELIGIBLE: too_old', code: 'P0001' },
      })),
    );
    const refused = await repo.create(Review.post(newReview()));
    expect(!refused.ok && refused.error.code).toBe('REVIEW_INVOICE_NOT_ELIGIBLE');
    expect(!refused.ok && refused.error.details).toMatchObject({ reason: 'too_old' });
    const broken = await new SupabaseReviewRepository(
      new ScriptedSupabase(() => ({ data: { id: 'not-a-row' } })),
    ).findById(FIXTURE.review1);
    expect(!broken.ok && broken.error.code).toBe('ROW_SHAPE_INVALID');
    const empty = await new SupabaseReviewRepository(
      new ScriptedSupabase(() => ({ data: null })),
    ).create(Review.post(newReview()));
    expect(!empty.ok && empty.error.code).toBe('UNEXPECTED');
  });
});

describe('mapSupabaseError', () => {
  it.each([
    [{ message: 'REVIEW_ALREADY_EXISTS: live review exists' }, 'REVIEW_ALREADY_EXISTS'],
    [{ message: 'FORBIDDEN: review.reply', code: '42501' }, 'FORBIDDEN'],
    [{ message: 'UNAUTHENTICATED: sign in', code: '28000' }, 'UNAUTHENTICATED'],
    [{ message: 'CONFLICT: version moved' }, 'CONFLICT'],
    [
      {
        message:
          'duplicate key value violates unique constraint "reviews_one_live_per_subject_idx"',
        code: '23505',
      },
      'REVIEW_ALREADY_EXISTS',
    ],
    [{ message: 'duplicate key value', code: '23505' }, 'CONFLICT'],
    [{ message: 'permission denied for table reviews', code: '42501' }, 'FORBIDDEN'],
    [{ message: 'JWT expired', code: '28000' }, 'UNAUTHENTICATED'],
    [{ message: 'connection reset' }, 'UNEXPECTED'],
  ])('maps %j to %s', (error, code) => {
    expect(mapSupabaseError(error).code).toBe(code);
  });

  it('keeps an unknown invoice reason as plain detail', () => {
    expect(
      mapSupabaseError({ message: 'REVIEW_INVOICE_NOT_ELIGIBLE: weird' }).details,
    ).toMatchObject({
      detail: 'weird',
    });
  });
});

describe('the other Supabase adapters', () => {
  it('replies, votes and aggregates call the right functions and tables', async () => {
    const client = new ScriptedSupabase((call) => {
      if (call.target === FUNCTIONS.reply || call.target === TABLES.replies)
        return { data: replyRow() };
      if (call.target === FUNCTIONS.vote)
        return { data: { review_id: FIXTURE.review1, helpful_count: 3, voted: true } };
      return {
        data: [
          {
            subject_type: 'product',
            subject_id: FIXTURE.productA,
            organization_id: FIXTURE.orgA,
            review_count: 3,
            average: '4.33',
            histogram: { '3': 1, '5': 2 },
            updated_at: '2026-04-01T09:00:00.123456+00:00',
          },
        ],
      };
    });
    const reply = Reply.create({
      reviewId: FIXTURE.review1,
      organizationId: FIXTURE.orgA,
      body: 'Thanks',
      by: FIXTURE.other,
      at: FIXTURE.postedAt,
    });
    if (!reply.ok) throw new Error('reply');
    const saved = await new SupabaseReplyRepository(client).save(reply.value, null);
    expect(saved.ok && saved.value.props).toMatchObject({
      body: 'Thanks for visiting',
      version: 1,
    });
    expect(client.last()?.args).toEqual({
      p_review_id: FIXTURE.review1,
      p_body: 'Thanks',
      p_expected_version: null,
    });
    const found = await new SupabaseReplyRepository(client).findByReview(FIXTURE.review1);
    expect(found.ok && found.value?.props.reviewId).toBe(FIXTURE.review1);
    expect(
      await new SupabaseHelpfulVoteRepository(client).cast(FIXTURE.review1, FIXTURE.other, true),
    ).toEqual({
      ok: true,
      value: { reviewId: FIXTURE.review1, helpfulCount: 3, voted: true },
    });
    const aggregates = new SupabaseRatingAggregateRepository(client);
    const listed = await aggregates.list('product', [FIXTURE.productA.toUpperCase()]);
    expect(listed.ok && listed.value[0]).toMatchObject({
      count: 3,
      averageHundredths: 433,
      histogram: { 3: 1, 5: 2, 1: 0 },
    });
    expect(client.last()?.ops).toContainEqual({
      op: 'in',
      args: ['subject_id', [FIXTURE.productA]],
    });
    expect(await aggregates.list('product', [])).toEqual({ ok: true, value: [] });
  });

  it('the read model passes the cursor keys and parses masked rows', async () => {
    const client = new ScriptedSupabase((call) =>
      call.target === FUNCTIONS.listPublic || call.target === FUNCTIONS.getPublic
        ? { data: call.target === FUNCTIONS.getPublic ? publicRow() : [publicRow()] }
        : { data: call.target === FUNCTIONS.findMine ? recordRow() : [recordRow()] },
    );
    const model = new SupabaseReviewReadModel(client);
    const cursor = {
      sort: 'most_helpful',
      id: FIXTURE.review1,
      postedAt: FIXTURE.postedAt,
      rating: null,
      helpfulCount: 7,
    } as const;
    const page = await model.listForSubject(
      {
        subject: { subjectType: 'business', subjectId: FIXTURE.orgA },
        sort: 'most_helpful',
        cursor,
        limit: 26,
      },
      null,
    );
    expect(page.ok && page.value[0]).toMatchObject({
      authorName: 'Priya M.',
      reply: { body: 'Thanks' },
    });
    expect(client.last()?.args).toEqual({
      p_subject_type: 'business',
      p_subject_id: FIXTURE.orgA,
      p_sort: 'most_helpful',
      p_after_at: FIXTURE.postedAt.toISOString(),
      p_after_id: FIXTURE.review1,
      p_after_rating: null,
      p_after_helpful: 7,
      p_limit: 26,
    });
    expect((await model.getForViewer(FIXTURE.review1, null)).ok).toBe(true);
    const mine = await model.listByAuthor(FIXTURE.author, { cursor: null, limit: 11 });
    expect(mine.ok && mine.value[0]?.authorName).toBe('Priya M.');
    expect(client.last()?.args).toEqual({ p_after_at: null, p_after_id: null, p_limit: 11 });
    expect(
      (
        await model.findByAuthorAndSubject(FIXTURE.author, {
          subjectType: 'business',
          subjectId: FIXTURE.orgA,
        })
      ).ok,
    ).toBe(true);
    await model.listForOrganization(FIXTURE.orgA, {
      status: 'hidden',
      subjectType: null,
      subjectId: null,
      cursor: null,
      limit: 5,
    });
    expect(client.last()).toMatchObject({
      target: FUNCTIONS.listForOrganization,
      args: { p_organization_id: FIXTURE.orgA, p_status: 'hidden', p_limit: 5 },
    });
  });

  it('subject context and photo checks go through their functions', async () => {
    const client = new ScriptedSupabase((call) =>
      call.target === FUNCTIONS.subjectContext
        ? {
            data: {
              subject_type: 'business',
              subject_id: FIXTURE.orgA,
              organization_id: FIXTURE.orgA,
              reviewer_is_member: true,
            },
          }
        : { data: [FIXTURE.photo2] },
    );
    const subject = await new SupabaseReviewSubjectDirectory(client).resolve(
      { subjectType: 'business', subjectId: FIXTURE.orgA },
      FIXTURE.author,
    );
    expect(subject.ok && subject.value).toEqual({
      subjectType: 'business',
      subjectId: FIXTURE.orgA,
      organizationId: FIXTURE.orgA,
      reviewerIsMember: true,
    });
    const photos = new SupabaseReviewPhotoVerifier(client);
    expect(await photos.unusable(FIXTURE.author, [FIXTURE.photo1, FIXTURE.photo2])).toEqual({
      ok: true,
      value: [FIXTURE.photo2],
    });
    expect(await photos.unusable(FIXTURE.author, [])).toEqual({ ok: true, value: [] });
    expect(await outboxAppendedBySql.publish([])).toBeUndefined();
  });
});

describe('real supabase-js client', () => {
  it('is compatible with the narrow client the adapters use', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asSupabaseLike(real);
    const chain = like
      .from(TABLES.reviews)
      .select('*')
      .eq('user_id', FIXTURE.author)
      .neq('status', 'removed')
      .in('subject_id', [FIXTURE.orgA])
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof like.rpc(FUNCTIONS.listPublic, {}).then).toBe('function');
    const store = new InMemoryReviewsStore(
      { next: () => asId(FIXTURE.review1) },
      { now: () => FIXTURE.postedAt },
      outboxAppendedBySql,
    );
    const { deps, module } = createSupabaseReviews({
      client: like,
      invoices: new InMemoryReviewerInvoiceLookup(store),
      customerLinks: new InMemoryCustomerLinkLookup(store),
      reporter: new InMemoryReviewReporter(store),
    });
    expect(deps.reviews).toBeInstanceOf(SupabaseReviewRepository);
    expect(deps.readModel).toBeInstanceOf(SupabaseReviewReadModel);
    expect(deps.publisher).toBe(outboxAppendedBySql);
    expect(module.handlers).toHaveLength(2);
  });
});
