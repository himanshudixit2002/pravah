import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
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
    const supabase = createSupabaseCustomers({
      client: new FakeSupabase({ hasher }),
      sender: new MockContactVerificationSender(),
      hasher,
    });
    expect(supabase.deps.config.otpTtlSeconds).toBe(600);
    expect(supabase.facts).toBeDefined();
    expect(supabase.lookups).toBeDefined();
  });
});
