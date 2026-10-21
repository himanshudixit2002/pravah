import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STORAGE_QUOTA_BYTES,
  GIGABYTE,
  checkQuota,
  createStorageQuotaPolicy,
} from './quota';

describe('storage quota', () => {
  it('defaults to 2 GB and honours the hook', async () => {
    expect(DEFAULT_STORAGE_QUOTA_BYTES).toBe(2 * GIGABYTE);
    expect(await createStorageQuotaPolicy().limitBytes(WELL_KNOWN.organizationA)).toBe(
      2 * GIGABYTE,
    );
    expect(
      await createStorageQuotaPolicy({ defaultBytes: 10 }).limitBytes(WELL_KNOWN.organizationA),
    ).toBe(10);
    const hooked = createStorageQuotaPolicy({
      defaultBytes: 10,
      resolve: (org) =>
        Promise.resolve(
          org === WELL_KNOWN.organizationA
            ? 99
            : org === WELL_KNOWN.organizationB
              ? null
              : undefined,
        ),
    });
    expect(await hooked.limitBytes(WELL_KNOWN.organizationA)).toBe(99);
    expect(await hooked.limitBytes(WELL_KNOWN.organizationB)).toBeNull();
    expect(
      await hooked.limitBytes(WELL_KNOWN.ownerA as unknown as typeof WELL_KNOWN.organizationA),
    ).toBe(10);
  });

  it('checks headroom and treats null as unlimited', () => {
    expect(checkQuota({ usedBytes: 0, limitBytes: null, incomingBytes: 10 ** 12 }).ok).toBe(true);
    expect(checkQuota({ usedBytes: 90, limitBytes: 100, incomingBytes: 10 }).ok).toBe(true);
    const over = checkQuota({ usedBytes: 90, limitBytes: 100, incomingBytes: 11 });
    expect(!over.ok && over.error.code).toBe('FILE_QUOTA_EXCEEDED');
    if (!over.ok)
      expect(over.error.details).toEqual({ usedBytes: 90, limitBytes: 100, incomingBytes: 11 });
  });
});
