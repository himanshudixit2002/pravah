import type { Metadata } from 'next';

/**
 * Metadata for public pages: a title, a description cut at a word boundary to what search results
 * show, the canonical URL (relative: the root layout sets `metadataBase`), Open Graph and Twitter
 * cards with a share image. Pages that must not be indexed (thin or personal) pass `noIndex`.
 */
export const DESCRIPTION_MAX = 160;
/** The shell's `/api/og` accepts these lengths; longer text is trimmed before it gets there. */
export const OG_TITLE_MAX = 90;
export const OG_SUBTITLE_MAX = 140;
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** Trims to `max` characters on a word boundary, with an ellipsis when something was cut. */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:!?-]+$/, '')}…`;
}

/** `/api/og?title=...&subtitle=...`: the shell's branded share image with this page's text. */
export function ogImagePath(title: string, subtitle?: string | null): string {
  const params = new URLSearchParams({ title: truncate(title, OG_TITLE_MAX) });
  if (subtitle?.trim()) params.set('subtitle', truncate(subtitle, OG_SUBTITLE_MAX));
  return `/api/og?${params.toString()}`;
}

export interface PageMetadataInput {
  readonly title: string;
  readonly description?: string | null;
  /** The page's own path, e.g. `/b/chai-point`; becomes the canonical URL. */
  readonly path: string;
  /** A ready share image (absolute or root-relative); defaults to the branded `/api/og` card. */
  readonly image?: { readonly url: string; readonly alt: string } | null;
  readonly ogSubtitle?: string | null;
  readonly type?: 'website' | 'article' | 'profile';
  readonly noIndex?: boolean;
  readonly keywords?: readonly string[];
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
  const description = input.description ? truncate(input.description, DESCRIPTION_MAX) : undefined;
  const image = input.image ?? {
    url: ogImagePath(input.title, input.ogSubtitle ?? input.description ?? null),
    alt: input.title,
  };
  const images = [{ url: image.url, alt: image.alt, ...OG_IMAGE_SIZE }];
  return {
    title: input.title,
    ...(description ? { description } : {}),
    ...(input.keywords && input.keywords.length > 0 ? { keywords: [...input.keywords] } : {}),
    alternates: { canonical: input.path },
    openGraph: {
      type: input.type ?? 'website',
      title: input.title,
      ...(description ? { description } : {}),
      url: input.path,
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title: input.title,
      ...(description ? { description } : {}),
      images: [image.url],
    },
    ...(input.noIndex ? { robots: { index: false, follow: true } } : {}),
  };
}
