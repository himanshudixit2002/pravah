import { FixedClock, SequentialIdGenerator, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { CustomerErrors } from '../../domain/errors';
import { WebCryptoOtpHasher, utf8Bytes } from '../otp-hasher';
import { mapSupabaseError } from './errors';
import { FakeSupabase } from './fake-supabase';
import { SupabaseLinkVerificationRepository } from './link-verification-repository';
import { CustomerRowSchema, StatsRowSchema, parseRow, parseRows } from './rows';

describe('mapSupabaseError', () => {
  it('maps CODE: detail messages onto domain errors', () => {
    const rateLimited = mapSupabaseError({
      message: 'LINK_RATE_LIMITED: 3 per hour',
      code: 'P0001',
    });
    expect(rateLimited.code).toBe('LINK_RATE_LIMITED');
    expect(rateLimited.details).toMatchObject({ reason: '3 per hour', pgCode: 'P0001' });
    const forbidden = mapSupabaseError({ message: 'FORBIDDEN: customer.manage', code: '42501' });
    expect(forbidden.code).toBe('FORBIDDEN');
    const bare = mapSupabaseError({ message: 'SEGMENT_NOT_FOUND' });
    expect(bare.code).toBe('SEGMENT_NOT_FOUND');
    const duplicate = mapSupabaseError({
      message: 'CUSTOMER_DUPLICATE: cccccccc-0000-4000-8000-000000000001',
    });
    expect(duplicate.code).toBe('CUSTOMER_DUPLICATE');
    expect(duplicate.details.existingCustomerId).toBe('cccccccc-0000-4000-8000-000000000001');
  });

  it('maps Postgres error codes when the message is not ours', () => {
    expect(mapSupabaseError({ message: 'permission denied', code: '42501' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'no session', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'duplicate key', code: '23505' }).code).toBe(
      'CUSTOMER_DUPLICATE',
    );
    expect(
      mapSupabaseError(
        { message: 'duplicate key', code: '23505' },
        { unique: CustomerErrors.SegmentDuplicate },
      ).code,
    ).toBe('SEGMENT_DUPLICATE');
    const foreignKey = { message: 'violates foreign key constraint', code: '23503' };
    expect(mapSupabaseError(foreignKey).code).toBe('UNEXPECTED');
    expect(mapSupabaseError(foreignKey, { foreignKey: CustomerErrors.NotFound }).code).toBe(
      'CUSTOMER_NOT_FOUND',
    );
    const unexpected = mapSupabaseError({ message: 'connection reset', details: 'socket' });
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toEqual({ message: 'connection reset', pgDetails: 'socket' });
  });
});

describe('row parsing', () => {
  it('reports invalid rows as unexpected failures with the issues', () => {
    const bad = parseRow(CustomerRowSchema, { id: 'nope' });
    expect(!bad.ok && bad.error.code).toBe('UNEXPECTED');
    expect(!bad.ok && (bad.error.details.issues as string[]).some((i) => i.startsWith('id'))).toBe(
      true,
    );
    expect(parseRows(StatsRowSchema, null)).toEqual({ ok: true, value: [] });
    const notArray = parseRows(StatsRowSchema, { customer_id: 'x' });
    expect(notArray.ok).toBe(false);
  });

  it('accepts bigint columns as numbers or strings', () => {
    const base = {
      customer_id: 'cccccccc-0000-4000-8000-000000000001',
      organization_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      visit_count: 1,
      currency: 'INR',
      first_purchase_at: null,
      last_purchase_at: null,
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    const asNumber = parseRow(StatsRowSchema, {
      ...base,
      lifetime_spend_minor: 1250,
      outstanding_minor: 0,
    });
    expect(asNumber.ok && asNumber.value.lifetime_spend_minor).toBe(1250n);
    const asString = parseRow(StatsRowSchema, {
      ...base,
      lifetime_spend_minor: '9007199254740993',
      outstanding_minor: '-5',
    });
    expect(asString.ok && asString.value.lifetime_spend_minor).toBe(9007199254740993n);
    expect(asString.ok && asString.value.outstanding_minor).toBe(-5n);
    expect(
      parseRow(StatsRowSchema, { ...base, lifetime_spend_minor: '1.5', outstanding_minor: 0 }).ok,
    ).toBe(false);
  });
});

describe('WebCryptoOtpHasher', () => {
  it('computes SHA-256 hex digests', async () => {
    const hasher = new WebCryptoOtpHasher();
    expect(await hasher.sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await hasher.sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(Array.from(utf8Bytes('a€😀'))).toEqual([0x61, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80]);
  });
});

describe('FakeSupabase', () => {
  it('refuses user-scoped functions without a session and unknown functions', async () => {
    const db = new FakeSupabase({
      clock: new FixedClock(),
      ids: new SequentialIdGenerator(),
      hasher: new WebCryptoOtpHasher(),
    });
    const links = new SupabaseLinkVerificationRepository(db, db.serviceClient());
    const result = await links.listLinkedBusinesses(asId('aaaaaaaa-0000-4000-8000-000000000001'));
    expect(!result.ok && result.error.code).toBe('UNAUTHENTICATED');
    const unknown = await db.rpc('customers_nope', {});
    expect(unknown.error?.message).toMatch(/unknown function/);
    const missing = await links.findById(asId('aaaaaaaa-0000-4000-8000-000000000001'));
    expect(missing).toEqual({ ok: true, value: null });
  });
});
