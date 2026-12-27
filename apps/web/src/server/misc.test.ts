import { ok, err, CommonErrors } from '@pravah/kernel';
import { THEME_STORAGE_KEY } from '@pravah/ui-web/components/theme';
import { describe, expect, it, vi } from 'vitest';
import { THEME_KEY, THEME_SCRIPT } from '@/components/theme/theme-script';
import { cacheTags } from '@/lib/cache-tags';
import { clientIp, describeDevice } from '@/lib/device';
import { FilesBackedFileLookup } from './modules/catalog-file-lookup';
import { acceptCorrelationId } from './security/request-headers';

describe('theme script', () => {
  it('reads the same storage key as ui-web’s ThemeProvider', () => {
    expect(THEME_KEY).toBe(THEME_STORAGE_KEY);
    expect(THEME_SCRIPT).toContain(JSON.stringify(THEME_STORAGE_KEY));
  });
});

describe('cache tags', () => {
  it('follows the documented conventions', () => {
    expect(cacheTags.org('o-1')).toBe('org:o-1');
    expect(cacheTags.storefront('Chai-Point')).toBe('storefront:chai-point');
    expect(cacheTags.product('p-1')).toBe('product:p-1');
    expect(cacheTags.campaign('c-1')).toBe('campaign:c-1');
    expect(cacheTags.plans()).toBe('plans');
    expect(() => cacheTags.product('')).toThrow(RangeError);
    expect(() => cacheTags.product('x'.repeat(300))).toThrow(RangeError);
  });
});

describe('device descriptions', () => {
  it('labels common browsers and systems', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      ),
    ).toBe('Safari on macOS');
    expect(
      describeDevice(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome on Android');
    expect(
      describeDevice(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 Edg/129.0',
      ),
    ).toBe('Edge on Windows');
    expect(describeDevice(null)).toBeNull();
  });

  it('takes the first forwarded address', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }))).toBe(
      '203.0.113.7',
    );
    expect(clientIp(new Headers({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1');
    expect(clientIp(new Headers())).toBeNull();
  });
});

describe('correlation ids', () => {
  it('keeps id-like upstream values and replaces anything else', () => {
    const fresh = () => 'fresh-id-1234';
    expect(acceptCorrelationId('3f2b9c1e-7d1a-4c55-9a77-0f8f2a8b1c22', fresh)).toBe(
      '3f2b9c1e-7d1a-4c55-9a77-0f8f2a8b1c22',
    );
    expect(acceptCorrelationId('bad id\nwith newline', fresh)).toBe('fresh-id-1234');
    expect(acceptCorrelationId(null, fresh)).toBe('fresh-id-1234');
  });
});

describe('FilesBackedFileLookup', () => {
  const file = (organizationId: string, ready: boolean) => ({ organizationId, isReady: ready });
  it('accepts only ready files of the same organization', async () => {
    const findById = vi.fn(async (id: string) =>
      ok(
        (
          {
            a: file('org-1', true),
            b: file('org-2', true),
            c: file('org-1', false),
          } as Record<string, unknown>
        )[id] ?? null,
      ),
    );
    const lookup = new FilesBackedFileLookup({ findById } as never);
    const result = await lookup.existing('org-1' as never, ['a', 'b', 'c', 'missing', 'a']);
    expect(result.ok && [...result.value]).toEqual(['a']);
    expect(findById).toHaveBeenCalledTimes(4);
  });

  it('fails as a whole when the repository fails', async () => {
    const lookup = new FilesBackedFileLookup({
      findById: async () => err(CommonErrors.Unexpected()),
    } as never);
    const result = await lookup.existing('org-1' as never, ['a']);
    expect(result.ok).toBe(false);
  });
});
