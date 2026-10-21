import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { STORAGE_PATH_MAX_LENGTH, buildStoragePath, isValidStoragePath } from './storage-path';
import { type FileId } from './types';

const ID = asId<'FileId'>('00000000-0000-4000-8000-000000000007') as FileId;

describe('storage paths', () => {
  it('builds organization and user paths', () => {
    expect(
      buildStoragePath({
        ownership: 'organization',
        organizationId: WELL_KNOWN.organizationA,
        ownerUserId: null,
        purpose: 'logo',
        fileId: ID,
        extension: 'png',
      }),
    ).toBe(`${WELL_KNOWN.organizationA}/logo/${ID}.png`);
    expect(
      buildStoragePath({
        ownership: 'user',
        organizationId: WELL_KNOWN.organizationA,
        ownerUserId: WELL_KNOWN.ownerA,
        purpose: 'avatar',
        fileId: ID,
        extension: 'jpg',
      }),
    ).toBe(`users/${WELL_KNOWN.ownerA}/avatar/${ID}.jpg`);
    expect(
      buildStoragePath({
        ownership: 'user',
        organizationId: null,
        ownerUserId: null,
        purpose: 'avatar',
        fileId: ID,
        extension: 'jpg',
      }),
    ).toBe(`users/anonymous/avatar/${ID}.jpg`);
    expect(
      buildStoragePath({
        ownership: 'organization',
        organizationId: null,
        ownerUserId: null,
        purpose: 'other',
        fileId: ID,
        extension: 'pdf',
      }),
    ).toBe(`shared/other/${ID}.pdf`);
  });

  it('validates paths strictly', () => {
    expect(isValidStoragePath(`${WELL_KNOWN.organizationA}/logo/${ID}.png`)).toBe(true);
    expect(isValidStoragePath('a/b-c_d.e')).toBe(true);
    for (const bad of [
      '',
      '/a',
      'a/',
      'a//b',
      '../a',
      'a/../b',
      '.hidden',
      'a b',
      'a/b?c',
      'x'.repeat(STORAGE_PATH_MAX_LENGTH + 1),
    ]) {
      expect(isValidStoragePath(bad)).toBe(false);
    }
    expect(isValidStoragePath('x'.repeat(STORAGE_PATH_MAX_LENGTH))).toBe(true);
  });
});
