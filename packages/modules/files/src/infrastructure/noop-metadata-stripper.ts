import { ok, type AsyncResult } from '@pravah/kernel';
import { type MetadataStripper } from '../domain/ports';

/**
 * Web composition: the browser uploads straight to storage, so there is no server hop to strip EXIF
 * from originals. Derived images (every URL with a transform) are re-encoded by Supabase and carry no
 * metadata, which is what the UI serves. TODO(later-exif-strip-edge): an Edge Function adapter that
 * rewrites originals in place after `FileUploaded`.
 */
export class NoopMetadataStripper implements MetadataStripper {
  strip(bytes: Uint8Array, _contentType: string): AsyncResult<Uint8Array> {
    return Promise.resolve(ok(bytes));
  }
}
