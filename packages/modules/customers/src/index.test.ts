import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as testing from './infrastructure/__contracts__';
import * as api from './index';
import {
  FakeSupabase,
  MODULE_NAME,
  MockContactVerificationSender,
  WebCryptoOtpHasher,
  createInMemoryCustomers,
  createSupabaseCustomers,
} from './index';

describe('customers module', () => {
  it('exposes its name and composes on fakes or Supabase', () => {
    expect(MODULE_NAME).toBe('customers');
    const inMemory = createInMemoryCustomers({
      clock: new FixedClock(),
      ids: new SequentialIdGenerator(),
    });
    expect(Object.keys(inMemory.useCases).sort()).toEqual([
      'addAddress',
      'addNote',
      'confirmLinkVerification',
      'createCustomer',
      'createSegment',
      'deleteCustomer',
      'exportCustomers',
      'findDuplicates',
      'importCustomers',
      'linkByInvoiceQr',
      'listMyLinkedBusinesses',
      'mergeCustomers',
      'previewSegment',
      'startLinkVerification',
      'tagCustomer',
      'updateCustomer',
      'updateSegment',
    ]);
    expect(Object.keys(inMemory.queries).sort()).toEqual([
      'getCustomer360',
      'listCustomers',
      'listSegments',
    ]);
    expect(inMemory.handlers).toHaveLength(5);
    const hasher = new WebCryptoOtpHasher();
    const db = new FakeSupabase({ hasher });
    const supabase = createSupabaseCustomers({
      client: db,
      serviceClient: db.serviceClient(),
      sender: new MockContactVerificationSender(),
      hasher,
    });
    expect(supabase.deps.config.otpTtlSeconds).toBe(600);
    expect(supabase.facts).toBeDefined();
    expect(supabase.lookups).toBeDefined();
  });

  it('keeps the Vitest contract suites out of the runtime entry and publishes them as /testing', () => {
    expect(Object.keys(api).filter((name) => name.endsWith('Contract'))).toEqual([]);
    const Manifest = z.object({
      exports: z.record(z.string(), z.object({ types: z.string(), default: z.string() })),
    });
    const raw: unknown = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );
    expect(Manifest.parse(raw).exports['./testing']).toEqual({
      types: './src/infrastructure/__contracts__/index.ts',
      default: './src/infrastructure/__contracts__/index.ts',
    });
    expect(
      Object.keys(testing)
        .filter((name) => name.endsWith('Contract'))
        .sort(),
    ).toEqual([
      'addressRepositoryContract',
      'customerRepositoryContract',
      'linkVerificationContract',
      'segmentRepositoryContract',
      'statsRepositoryContract',
    ]);
  });
});
