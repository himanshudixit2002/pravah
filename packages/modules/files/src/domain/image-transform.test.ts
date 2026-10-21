import { describe, expect, it } from 'vitest';
import { normalizeImageTransform, transformToQuery } from './image-transform';

describe('image transforms', () => {
  it('normalises valid transforms and drops empty ones', () => {
    expect(normalizeImageTransform(undefined)).toEqual({ ok: true, value: undefined });
    expect(normalizeImageTransform({})).toEqual({ ok: true, value: undefined });
    expect(normalizeImageTransform({ width: undefined, quality: undefined })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(
      normalizeImageTransform({
        width: 320,
        height: 200,
        quality: 80,
        resize: 'contain',
        format: 'origin',
      }),
    ).toEqual({
      ok: true,
      value: { width: 320, height: 200, quality: 80, resize: 'contain', format: 'origin' },
    });
  });

  it('rejects out-of-range values', () => {
    for (const bad of [
      { width: 0 },
      { height: 5001 },
      { width: 1.5 },
      { quality: 19 },
      { quality: 101 },
      { quality: 50.5 },
      { resize: 'stretch' as 'cover' },
    ]) {
      const result = normalizeImageTransform(bad);
      expect(!result.ok && result.error.code).toBe('FILE_INVALID_TRANSFORM');
    }
  });

  it('serialises to query parameters in a stable order', () => {
    expect(transformToQuery(undefined)).toBe('');
    expect(
      transformToQuery({ quality: 75, width: 100, format: 'origin', resize: 'fill', height: 50 }),
    ).toBe('width=100&height=50&resize=fill&quality=75&format=origin');
  });
});
