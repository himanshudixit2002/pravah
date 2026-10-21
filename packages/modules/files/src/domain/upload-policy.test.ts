import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EXTENSIONS,
  KIND_RULES,
  MEGABYTE,
  PURPOSE_RULES,
  allowedContentTypesFor,
  bucketFor,
  isAllowedContentType,
  kindOf,
  maxBytesFor,
  normalizeContentType,
  validateUpload,
} from './upload-policy';
import { FILE_PURPOSES, type FilePurpose } from './types';

const ALL_TYPES = Object.keys(EXTENSIONS);
const extensionOf = (type: string) => (isAllowedContentType(type) ? EXTENSIONS[type] : undefined);

describe('validateUpload matrix', () => {
  const cases: [FilePurpose, string, number, string | null][] = [
    ['logo', 'image/png', 10 * MEGABYTE, null],
    ['logo', 'image/png', 10 * MEGABYTE + 1, 'FILE_TOO_LARGE'],
    ['logo', 'application/pdf', 100, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['product_image', 'image/webp', 1, null],
    ['product_image', 'image/gif', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['avatar', 'image/avif', 5 * MEGABYTE, null],
    ['avatar', 'text/csv', 5, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['prize_image', 'image/jpeg', 2 * MEGABYTE, null],
    ['invoice_pdf', 'application/pdf', 25 * MEGABYTE, null],
    ['invoice_pdf', 'application/pdf', 25 * MEGABYTE + 1, 'FILE_TOO_LARGE'],
    ['invoice_pdf', 'image/png', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['claim_upload', 'image/jpeg', 1, null],
    ['claim_upload', 'application/pdf', 1, null],
    ['claim_upload', 'text/csv', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['verification_doc', 'application/pdf', 20 * MEGABYTE, null],
    ['receipt', 'image/png', 1, null],
    ['import', 'text/csv', 50 * MEGABYTE, null],
    ['import', 'text/csv', 50 * MEGABYTE + 1, 'FILE_TOO_LARGE'],
    ['import', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 1, null],
    ['import', 'application/pdf', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['export', 'application/pdf', 1, null],
    ['export', 'text/csv', 1, null],
    ['export', 'image/png', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['other', 'image/png', 1, null],
    ['other', 'application/pdf', 1, null],
    ['other', 'text/csv', 1, null],
    ['other', 'application/zip', 1, 'FILE_UNSUPPORTED_CONTENT_TYPE'],
    ['other', 'image/png', 0, 'VALIDATION_FAILED'],
    ['other', 'image/png', 1.5, 'VALIDATION_FAILED'],
    ['other', 'image/png', -1, 'VALIDATION_FAILED'],
  ];

  it.each(cases)('%s + %s + %d bytes -> %s', (purpose, contentType, sizeBytes, code) => {
    const result = validateUpload({ purpose, contentType, sizeBytes });
    if (code === null) {
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.purpose).toBe(purpose);
        expect(result.value.contentType).toBe(contentType);
        expect(result.value.visibility).toBe(PURPOSE_RULES[purpose].visibility);
        expect(result.value.bucket).toBe(bucketFor(PURPOSE_RULES[purpose].visibility));
        expect(result.value.ownership).toBe(PURPOSE_RULES[purpose].ownership);
        expect(result.value.extension).toBe(extensionOf(contentType));
        expect(result.value.maxBytes).toBe(maxBytesFor(contentType));
      }
    } else {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe(code);
    }
  });

  it('normalises content types before matching', () => {
    expect(normalizeContentType(' Image/PNG; charset=binary ')).toBe('image/png');
    const result = validateUpload({
      purpose: 'logo',
      contentType: 'IMAGE/JPEG; q=1',
      sizeBytes: 1,
    });
    expect(result.ok && result.value.contentType).toBe('image/jpeg');
    expect(kindOf('text/CSV')).toBe('spreadsheet');
    expect(kindOf('application/zip')).toBeNull();
    expect(maxBytesFor('application/zip')).toBeNull();
  });

  it('lists allowed types per purpose and maps every allowed type to an extension', () => {
    expect(allowedContentTypesFor('import')).toEqual(KIND_RULES.spreadsheet.contentTypes);
    expect(allowedContentTypesFor('other')).toHaveLength(ALL_TYPES.length);
    expect(isAllowedContentType('image/gif')).toBe(false);
    expect(isAllowedContentType('toString')).toBe(false);
    for (const purpose of FILE_PURPOSES) {
      for (const type of allowedContentTypesFor(purpose)) expect(extensionOf(type)).toBeDefined();
    }
    expect(bucketFor('public')).toBe('public-media');
    expect(bucketFor('private')).toBe('private-docs');
  });

  it('accepts every allowed (purpose, type) pair up to its cap and rejects one byte over', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...FILE_PURPOSES),
        fc.integer({ min: 1, max: 50 * MEGABYTE }),
        (purpose, size) => {
          for (const contentType of allowedContentTypesFor(purpose)) {
            const max = maxBytesFor(contentType) ?? 0;
            const result = validateUpload({ purpose, contentType, sizeBytes: Math.min(size, max) });
            expect(result.ok).toBe(true);
            const over = validateUpload({ purpose, contentType, sizeBytes: max + 1 });
            expect(!over.ok && over.error.code).toBe('FILE_TOO_LARGE');
          }
        },
      ),
    );
  });

  it('never accepts a type outside the purpose allow-list', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...FILE_PURPOSES),
        fc.constantFrom(...ALL_TYPES, 'application/zip', 'text/html', ''),
        fc.integer({ min: 1, max: MEGABYTE }),
        (purpose, contentType, sizeBytes) => {
          const allowed = allowedContentTypesFor(purpose).includes(contentType);
          const result = validateUpload({ purpose, contentType, sizeBytes });
          expect(result.ok).toBe(allowed);
        },
      ),
    );
  });
});
