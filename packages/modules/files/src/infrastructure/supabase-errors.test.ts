import { describe, expect, it } from 'vitest';
import { mapStorageError, mapSupabaseError } from './supabase-errors';

describe('mapSupabaseError', () => {
  it('parses CODE: message from SQL functions', () => {
    const forbidden = mapSupabaseError({ message: 'FORBIDDEN: file.upload required' }, { op: 'x' });
    expect(forbidden.code).toBe('FORBIDDEN');
    expect(forbidden.message).toBe('file.upload required');
    expect(forbidden.details).toEqual({ op: 'x', sql: 'FORBIDDEN: file.upload required' });
    expect(mapSupabaseError({ message: 'NOT_FOUND: file 1 not found' }).code).toBe(
      'FILE_NOT_FOUND',
    );
    expect(mapSupabaseError({ message: 'INVALID_STATE_TRANSITION: ready -> ready' }).code).toBe(
      'INVALID_STATE_TRANSITION',
    );
    expect(mapSupabaseError({ message: 'FILE_TOO_LARGE: 1 > 0' }).code).toBe('FILE_TOO_LARGE');
    expect(mapSupabaseError({ message: 'VALIDATION_FAILED: size' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'FILE_UNSUPPORTED_CONTENT_TYPE: x' }).code).toBe(
      'FILE_UNSUPPORTED_CONTENT_TYPE',
    );
    expect(mapSupabaseError({ message: 'FILE_INVALID_OWNER: x' }).code).toBe('FILE_INVALID_OWNER');
    // files_finalize's storage and quota checks keep their meaning instead of becoming Unexpected.
    for (const [message, code] of [
      ['FILE_OBJECT_MISSING: no object at private-docs/a.pdf', 'FILE_OBJECT_MISSING'],
      [
        'FILE_CONTENT_TYPE_MISMATCH: stored application/pdf for declared image/png',
        'FILE_CONTENT_TYPE_MISMATCH',
      ],
      [
        'FILE_QUOTA_EXCEEDED: 2147483000 bytes used, 1000 incoming, limit 2147483648',
        'FILE_QUOTA_EXCEEDED',
      ],
    ] as const) {
      const mapped = mapSupabaseError({ message, code: 'P0001' }, { op: 'files.finalize' });
      expect(mapped.code).toBe(code);
      expect(mapped.details).toEqual({ op: 'files.finalize', sql: message });
    }
    expect(mapSupabaseError({ message: 'CONFLICT' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'CONFLICT:   ' }).message).toBe(
      mapSupabaseError({ message: 'CONFLICT' }).message,
    );
    const bare = mapSupabaseError({ message: 'UNAUTHENTICATED' });
    expect(bare.code).toBe('UNAUTHENTICATED');
    expect(bare.message).toBe('Sign in to continue');
  });

  it('maps SQLSTATE and PostgREST codes, defaulting to Unexpected', () => {
    expect(mapSupabaseError({ message: 'duplicate key', code: '23505' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'check', code: '23514' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'null', code: '23502' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'fk', code: '23503' }).code).toBe('VALIDATION_FAILED');
    expect(
      mapSupabaseError({ message: 'new row violates row-level security policy', code: '42501' })
        .code,
    ).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'x', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'x', code: 'PGRST116' }).code).toBe('FILE_NOT_FOUND');
    const unexpected = mapSupabaseError(
      { message: 'SOMETHING_ELSE: boom', code: 'XX000', details: 'd' },
      { op: 'y' },
    );
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toEqual({
      op: 'y',
      message: 'SOMETHING_ELSE: boom',
      code: 'XX000',
      details: 'd',
    });
    expect(mapSupabaseError({ message: 'lower: case' }).code).toBe('UNEXPECTED');
  });
});

describe('mapStorageError', () => {
  it('distinguishes missing objects from storage failures', () => {
    expect(mapStorageError({ message: 'Object not found', statusCode: '404' }).code).toBe(
      'FILE_OBJECT_MISSING',
    );
    expect(mapStorageError({ message: 'The resource was not found' }).code).toBe(
      'FILE_OBJECT_MISSING',
    );
    expect(mapStorageError({ message: 'Bucket does not exist', status: 404 }).code).toBe(
      'FILE_OBJECT_MISSING',
    );
    const failure = mapStorageError(
      { message: 'Internal error', statusCode: 500 },
      { bucket: 'b' },
    );
    expect(failure.code).toBe('FILE_STORAGE_FAILURE');
    expect(failure.details).toEqual({ bucket: 'b', message: 'Internal error', status: '500' });
  });
});
