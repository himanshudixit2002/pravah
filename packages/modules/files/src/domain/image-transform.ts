import { err, ok, type Result } from '@pravah/kernel';
import { FileErrors } from './errors';

/** Resize modes Supabase image transformation supports. */
export const RESIZE_MODES = ['cover', 'contain', 'fill'] as const;
/** One of `RESIZE_MODES`. */
export type ResizeMode = (typeof RESIZE_MODES)[number];

/** Bounds Supabase applies to transforms: dimensions up to 5000 px, quality 20 to 100. */
export const IMAGE_TRANSFORM_LIMITS = {
  maxDimension: 5000,
  minQuality: 20,
  maxQuality: 100,
} as const;

/** Mirrors Supabase image transformation options; the same names appear as query parameters. */
export interface ImageTransform {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly quality?: number | undefined;
  readonly resize?: ResizeMode | undefined;
  /** `origin` keeps the source format; otherwise storage serves WebP/AVIF when the client accepts it. */
  readonly format?: 'origin' | undefined;
}

function isDimension(value: number | undefined): boolean {
  return (
    value === undefined ||
    (Number.isInteger(value) && value > 0 && value <= IMAGE_TRANSFORM_LIMITS.maxDimension)
  );
}

/** Validates a transform and strips empty ones so callers can test `transform === undefined`. */
export function normalizeImageTransform(
  input: ImageTransform | undefined,
): Result<ImageTransform | undefined> {
  if (input === undefined) return ok(undefined);
  if (!isDimension(input.width) || !isDimension(input.height)) {
    return err(FileErrors.InvalidTransform({ width: input.width, height: input.height }));
  }
  if (
    input.quality !== undefined &&
    (!Number.isInteger(input.quality) ||
      input.quality < IMAGE_TRANSFORM_LIMITS.minQuality ||
      input.quality > IMAGE_TRANSFORM_LIMITS.maxQuality)
  ) {
    return err(FileErrors.InvalidTransform({ quality: input.quality }));
  }
  if (input.resize !== undefined && !RESIZE_MODES.includes(input.resize)) {
    return err(FileErrors.InvalidTransform({ resize: input.resize }));
  }
  const normalized: ImageTransform = {
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.quality !== undefined ? { quality: input.quality } : {}),
    ...(input.resize !== undefined ? { resize: input.resize } : {}),
    ...(input.format !== undefined ? { format: input.format } : {}),
  };
  return ok(Object.keys(normalized).length === 0 ? undefined : normalized);
}

/** `width=320&height=240&quality=75` in the order Supabase documents them; empty string for no transform. */
export function transformToQuery(transform: ImageTransform | undefined): string {
  if (transform === undefined) return '';
  const parts: string[] = [];
  if (transform.width !== undefined) parts.push(`width=${transform.width}`);
  if (transform.height !== undefined) parts.push(`height=${transform.height}`);
  if (transform.resize !== undefined) parts.push(`resize=${transform.resize}`);
  if (transform.quality !== undefined) parts.push(`quality=${transform.quality}`);
  if (transform.format !== undefined) parts.push(`format=${transform.format}`);
  return parts.join('&');
}
