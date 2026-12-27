import { describe, expect, it } from 'vitest';
import {
  addedPhotos,
  applyContentPatch,
  sameContent,
  validateContent,
  validateRating,
} from './review-content';
import { BODY_MAX_LENGTH, MAX_PHOTOS, TITLE_MAX_LENGTH } from './types';
import { codePointLength } from './validation';
import { FIXTURE, SAMPLE_CONTENT } from './testing/fixtures';

const uuid = (n: number): string => `f0000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

describe('validateRating', () => {
  it.each([1, 2, 3, 4, 5])('accepts %i stars', (stars) => {
    expect(validateRating(stars)).toEqual({ ok: true, value: stars });
  });

  it.each([0, 6, -1, 4.5, Number.NaN])('refuses %s', (stars) => {
    const result = validateRating(stars);
    expect(!result.ok && result.error.details).toMatchObject({ field: 'rating' });
  });
});

describe('validateContent', () => {
  it('accepts a rating alone and normalises blank text to null', () => {
    expect(validateContent({ rating: 5, title: '   ', body: '' })).toEqual({
      ok: true,
      value: { rating: 5, title: null, body: null, photoFileIds: [] },
    });
  });

  it('trims text and lower-cases photo ids', () => {
    const result = validateContent({
      rating: 3,
      title: '  Okay  ',
      body: '\n Fine. \n',
      photoFileIds: [FIXTURE.photo1.toUpperCase()],
    });
    expect(result).toEqual({
      ok: true,
      value: { rating: 3, title: 'Okay', body: 'Fine.', photoFileIds: [FIXTURE.photo1] },
    });
  });

  it('caps title and body by characters, counting an emoji once', () => {
    const emojiTitle = '😀'.repeat(TITLE_MAX_LENGTH);
    expect(codePointLength(emojiTitle)).toBe(TITLE_MAX_LENGTH);
    expect(validateContent({ rating: 4, title: emojiTitle }).ok).toBe(true);
    const longTitle = validateContent({ rating: 4, title: 'x'.repeat(TITLE_MAX_LENGTH + 1) });
    expect(!longTitle.ok && longTitle.error.details).toMatchObject({ field: 'title' });
    const longBody = validateContent({ rating: 4, body: 'x'.repeat(BODY_MAX_LENGTH + 1) });
    expect(!longBody.ok && longBody.error.details).toMatchObject({ field: 'body' });
  });

  it('refuses control characters but keeps line breaks and tabs', () => {
    expect(validateContent({ rating: 4, body: 'line one\nline\ttwo' }).ok).toBe(true);
    const bell = validateContent({ rating: 4, body: 'ring \u0007 ring' });
    expect(!bell.ok && bell.error.details).toMatchObject({ field: 'body' });
    const c1 = validateContent({ rating: 4, title: 'odd \u0085 char' });
    expect(!c1.ok && c1.error.details).toMatchObject({ field: 'title' });
  });

  it('allows at most five distinct photo UUIDs', () => {
    const five = Array.from({ length: MAX_PHOTOS }, (_, i) => uuid(i + 1));
    expect(validateContent({ rating: 4, photoFileIds: five }).ok).toBe(true);
    const six = validateContent({ rating: 4, photoFileIds: [...five, uuid(9)] });
    expect(!six.ok && six.error.details).toMatchObject({ field: 'photoFileIds' });
    const duplicate = validateContent({
      rating: 4,
      photoFileIds: [FIXTURE.photo1, FIXTURE.photo1.toUpperCase()],
    });
    expect(!duplicate.ok && duplicate.error.details).toMatchObject({
      reason: 'entries must be distinct',
    });
    const notUuid = validateContent({ rating: 4, photoFileIds: ['photo.jpg'] });
    expect(!notUuid.ok && notUuid.error.details).toMatchObject({ field: 'photoFileIds' });
  });
});

describe('patching', () => {
  it('changes only the fields present and can clear text with null', () => {
    const patched = applyContentPatch(SAMPLE_CONTENT, { title: null, rating: 1 });
    expect(patched).toEqual({
      ok: true,
      value: { ...SAMPLE_CONTENT, title: null, rating: 1 },
    });
  });

  it('compares content field by field, photo order included', () => {
    const withPhotos = { ...SAMPLE_CONTENT, photoFileIds: [FIXTURE.photo1, FIXTURE.photo2] };
    expect(sameContent(SAMPLE_CONTENT, { ...SAMPLE_CONTENT })).toBe(true);
    expect(
      sameContent(withPhotos, { ...withPhotos, photoFileIds: [FIXTURE.photo2, FIXTURE.photo1] }),
    ).toBe(false);
    expect(sameContent(SAMPLE_CONTENT, { ...SAMPLE_CONTENT, body: 'other' })).toBe(false);
  });

  it('lists the photos an edit adds', () => {
    const before = { ...SAMPLE_CONTENT, photoFileIds: [FIXTURE.photo1] };
    const after = { ...SAMPLE_CONTENT, photoFileIds: [FIXTURE.photo1, FIXTURE.photo2] };
    expect(addedPhotos(before, after)).toEqual([FIXTURE.photo2]);
    expect(addedPhotos(after, before)).toEqual([]);
  });
});
