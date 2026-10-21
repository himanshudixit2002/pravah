import { err, ok, type Result } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { CATALOG_LIMITS, type FileId, type MediaId, type MediaKind } from './types';

export const ALT_TEXT_MAX_LENGTH = 300;

export interface ProductMediaProps {
  readonly id: MediaId;
  readonly fileId: FileId;
  readonly kind: MediaKind;
  readonly sortOrder: number;
  readonly altText: string | null;
  readonly isPrimary: boolean;
}

export interface MediaDraft {
  readonly fileId: FileId;
  readonly kind: MediaKind;
  readonly altText?: string | null | undefined;
  readonly isPrimary?: boolean | undefined;
}

/**
 * Normalises a media list: the given order becomes `sortOrder`, file ids are unique, at most one
 * item is flagged primary and it must be an image; with no flag the first image is primary. Media
 * ids survive reordering so other modules can keep referencing them.
 */
export function buildMedia(
  drafts: readonly MediaDraft[],
  existing: readonly ProductMediaProps[],
  newId: () => MediaId,
): Result<ProductMediaProps[]> {
  if (drafts.length > CATALOG_LIMITS.maxMedia) {
    return err(
      CatalogErrors.InvalidMedia({ reason: 'too many items', max: CATALOG_LIMITS.maxMedia }),
    );
  }
  const seen = new Set<string>();
  const flagged = drafts.filter((d) => d.isPrimary === true);
  if (flagged.length > 1) {
    return err(CatalogErrors.InvalidMedia({ reason: 'more than one primary' }));
  }
  if (flagged[0] !== undefined && flagged[0].kind !== 'image') {
    return err(CatalogErrors.InvalidMedia({ reason: 'primary must be an image' }));
  }
  const primaryFileId =
    flagged[0]?.fileId ?? drafts.find((d) => d.kind === 'image')?.fileId ?? null;
  const byFile = new Map(existing.map((m) => [m.fileId, m.id]));
  const out: ProductMediaProps[] = [];
  drafts.forEach((draft, index) => {
    const altText = draft.altText?.trim() ?? '';
    out.push({
      id: byFile.get(draft.fileId) ?? newId(),
      fileId: draft.fileId,
      kind: draft.kind,
      sortOrder: index,
      altText: altText.length === 0 ? null : altText.slice(0, ALT_TEXT_MAX_LENGTH),
      isPrimary: draft.fileId === primaryFileId,
    });
  });
  for (const item of out) {
    if (seen.has(item.fileId)) {
      return err(CatalogErrors.InvalidMedia({ reason: 'duplicate file', fileId: item.fileId }));
    }
    seen.add(item.fileId);
  }
  return ok(out);
}

export function primaryImageOf(media: readonly ProductMediaProps[]): FileId | null {
  return media.find((m) => m.isPrimary)?.fileId ?? null;
}

export function hasImage(media: readonly ProductMediaProps[]): boolean {
  return media.some((m) => m.kind === 'image');
}
