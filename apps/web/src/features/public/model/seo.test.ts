import { describe, expect, it } from 'vitest';
import { buildPageMetadata, ogImagePath, truncate } from './seo';

describe('page metadata', () => {
  it('cuts long text on a word boundary with an ellipsis', () => {
    expect(truncate('short text', 160)).toBe('short text');
    const cut = truncate('Masala chai, filter coffee and fresh bakes from the oldest café on FC Road', 40);
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).toBe('Masala chai, filter coffee and fresh…');
  });

  it('collapses whitespace before measuring', () => {
    expect(truncate('  a \n\n b  ', 10)).toBe('a b');
  });

  it('points share images at the branded card with trimmed text', () => {
    const path = ogImagePath('Chai Point', 'Café in Pune');
    expect(path).toBe('/api/og?title=Chai+Point&subtitle=Caf%C3%A9+in+Pune');
    const long = new URL(ogImagePath('x'.repeat(200)), 'https://pravah.example');
    expect(long.searchParams.get('title')?.length).toBeLessThanOrEqual(90);
    expect(long.searchParams.has('subtitle')).toBe(false);
  });

  it('sets the canonical URL, Open Graph and Twitter cards', () => {
    const metadata = buildPageMetadata({
      title: 'Chai Point',
      description: 'Café in Pune',
      path: '/b/chai-point',
      type: 'profile',
    });
    expect(metadata.alternates?.canonical).toBe('/b/chai-point');
    expect(metadata.openGraph).toMatchObject({
      type: 'profile',
      url: '/b/chai-point',
      title: 'Chai Point',
      description: 'Café in Pune',
      images: [{ url: '/api/og?title=Chai+Point&subtitle=Caf%C3%A9+in+Pune', width: 1200, height: 630 }],
    });
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image', title: 'Chai Point' });
    expect(metadata.robots).toBeUndefined();
  });

  it('uses a provided share image and can keep thin pages out of the index', () => {
    const metadata = buildPageMetadata({
      title: 'Search',
      path: '/search',
      image: { url: 'https://cdn.example/og.png', alt: 'Search' },
      noIndex: true,
    });
    expect(metadata.openGraph?.images).toEqual([
      { url: 'https://cdn.example/og.png', alt: 'Search', width: 1200, height: 630 },
    ]);
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.description).toBeUndefined();
  });
});
