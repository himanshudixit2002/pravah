import { type ImageTransform, transformToQuery } from './image-transform';
import { type ObjectRef } from './types';

/** Where Supabase Storage serves objects relative to the project URL. */
export const STORAGE_API_PREFIX = '/storage/v1';

/** Options of `ImageUrlBuilder`. */
export interface ImageUrlBuilderOptions {
  /** `https://<ref>.supabase.co` (no trailing slash). */
  readonly projectUrl: string;
  /** Default quality for `loader` when the caller passes none. */
  readonly defaultQuality?: number;
}

/** What `next/image` passes to a custom loader. */
export interface LoaderArgs {
  readonly width: number;
  readonly quality?: number | undefined;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function appendQuery(url: string, query: string): string {
  if (query.length === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/**
 * Builds public image URLs in the shape Supabase serves them, without a round trip to the storage API.
 * The result plugs into `next/image` (`loader`, `srcSet`) and `expo-image` alike. Signed URLs are not
 * built here: their transform is part of the signature, so `FileStorage.getSignedUrl` must produce them.
 */
export class ImageUrlBuilder {
  private readonly projectUrl: string;
  private readonly defaultQuality: number | undefined;

  constructor(options: ImageUrlBuilderOptions) {
    this.projectUrl = options.projectUrl.replace(/\/+$/, '');
    this.defaultQuality = options.defaultQuality;
  }

  /** Public object URL; with a transform it switches to the `render/image` endpoint. */
  publicUrl(ref: ObjectRef, transform?: ImageTransform): string {
    const route = transform === undefined ? 'object' : 'render/image';
    const base = `${this.projectUrl}${STORAGE_API_PREFIX}/${route}/public/${ref.bucket}/${encodePath(ref.path)}`;
    return appendQuery(base, transformToQuery(transform));
  }

  /** A `next/image` loader bound to one object. */
  loader(ref: ObjectRef): (args: LoaderArgs) => string {
    return (args) =>
      this.publicUrl(ref, {
        width: args.width,
        ...(args.quality !== undefined
          ? { quality: args.quality }
          : this.defaultQuality !== undefined
            ? { quality: this.defaultQuality }
            : {}),
      });
  }

  /** `url 320w, url 640w, ...` for a `srcset` attribute. */
  srcSet(ref: ObjectRef, widths: readonly number[], quality?: number): string {
    return widths
      .map(
        (width) =>
          `${this.publicUrl(ref, { width, ...(quality !== undefined ? { quality } : {}) })} ${width}w`,
      )
      .join(', ');
  }

  /** Appends transform parameters to an existing public URL (for URLs that came from storage itself). */
  static withTransform(publicUrl: string, transform: ImageTransform | undefined): string {
    const url =
      transform === undefined
        ? publicUrl
        : publicUrl.replace('/object/public/', '/render/image/public/');
    return appendQuery(url, transformToQuery(transform));
  }
}
