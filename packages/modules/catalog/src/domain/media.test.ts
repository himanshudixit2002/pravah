import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { buildMedia, hasImage, primaryImageOf } from './media';
import { anImage } from './testing/fixtures';
import { type MediaId } from './types';

let counter = 0;
const newId = (): MediaId => {
  counter += 1;
  return asId<'MediaId'>(`70000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
};
const F1 = '40000000-0000-4000-8000-000000000001';
const F2 = '40000000-0000-4000-8000-000000000002';
const F3 = '40000000-0000-4000-8000-000000000003';

describe('buildMedia', () => {
  it('orders items, picks the first image as primary and trims alt text', () => {
    const built = buildMedia(
      [anImage(F1, { kind: 'video' }), anImage(F2, { altText: '  Front  ' }), anImage(F3)],
      [],
      newId,
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.map((m) => [m.sortOrder, m.kind, m.isPrimary, m.altText])).toEqual([
      [0, 'video', false, null],
      [1, 'image', true, 'Front'],
      [2, 'image', false, null],
    ]);
    expect(primaryImageOf(built.value)).toBe(F2);
    expect(hasImage(built.value)).toBe(true);
  });

  it('honours an explicit primary flag and keeps media ids across reorders', () => {
    const first = buildMedia([anImage(F1), anImage(F2)], [], newId);
    if (!first.ok) throw new Error('setup');
    const second = buildMedia([anImage(F2, { isPrimary: true }), anImage(F1)], first.value, newId);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.map((m) => m.fileId)).toEqual([F2, F1]);
    expect(second.value[0]?.id).toBe(first.value[1]?.id);
    expect(second.value[1]?.id).toBe(first.value[0]?.id);
    expect(primaryImageOf(second.value)).toBe(F2);
  });

  it('rejects two primaries, a video primary, duplicates and too many items', () => {
    expect(
      buildMedia([anImage(F1, { isPrimary: true }), anImage(F2, { isPrimary: true })], [], newId),
    ).toMatchObject({ ok: false, error: { code: 'CATALOG_INVALID_MEDIA' } });
    expect(buildMedia([anImage(F1, { kind: 'video', isPrimary: true })], [], newId).ok).toBe(false);
    expect(buildMedia([anImage(F1), anImage(F1)], [], newId).ok).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) =>
      anImage(`40000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, '0')}`),
    );
    expect(buildMedia(many, [], newId).ok).toBe(false);
  });

  it('reports no primary image for a video-only list', () => {
    const built = buildMedia([anImage(F1, { kind: 'video' })], [], newId);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(primaryImageOf(built.value)).toBeNull();
    expect(hasImage(built.value)).toBe(false);
    expect(buildMedia([], [], newId)).toEqual({ ok: true, value: [] });
  });
});
