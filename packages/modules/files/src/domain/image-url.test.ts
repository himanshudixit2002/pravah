import { describe, expect, it } from 'vitest';
import { ImageUrlBuilder } from './image-url';
import { type ObjectRef } from './types';

const REF: ObjectRef = { bucket: 'public-media', path: 'org/logo/file 1.png' };

describe('ImageUrlBuilder', () => {
  const builder = new ImageUrlBuilder({ projectUrl: 'https://ref.supabase.co/' });

  it('builds plain and transformed public URLs with encoded paths', () => {
    expect(builder.publicUrl(REF)).toBe(
      'https://ref.supabase.co/storage/v1/object/public/public-media/org/logo/file%201.png',
    );
    expect(builder.publicUrl(REF, { width: 320, quality: 70 })).toBe(
      'https://ref.supabase.co/storage/v1/render/image/public/public-media/org/logo/file%201.png?width=320&quality=70',
    );
  });

  it('exposes a next/image loader and a srcset', () => {
    const loader = builder.loader(REF);
    expect(loader({ width: 640 })).toContain('?width=640');
    expect(loader({ width: 640, quality: 50 })).toContain('width=640&quality=50');
    const withDefault = new ImageUrlBuilder({ projectUrl: 'https://x', defaultQuality: 60 }).loader(
      REF,
    );
    expect(withDefault({ width: 10 })).toContain('width=10&quality=60');
    expect(withDefault({ width: 10, quality: 90 })).toContain('width=10&quality=90');
    expect(builder.srcSet(REF, [320, 640])).toBe(
      `${builder.publicUrl(REF, { width: 320 })} 320w, ${builder.publicUrl(REF, { width: 640 })} 640w`,
    );
    expect(builder.srcSet(REF, [100], 40)).toContain('width=100&quality=40 100w');
  });

  it('appends transforms to an existing public URL', () => {
    const plain = 'https://x/storage/v1/object/public/public-media/a.png';
    expect(ImageUrlBuilder.withTransform(plain, undefined)).toBe(plain);
    expect(ImageUrlBuilder.withTransform(plain, { width: 10 })).toBe(
      'https://x/storage/v1/render/image/public/public-media/a.png?width=10',
    );
    expect(ImageUrlBuilder.withTransform(`${plain}?v=2`, { height: 5 })).toBe(
      'https://x/storage/v1/render/image/public/public-media/a.png?v=2&height=5',
    );
  });
});
