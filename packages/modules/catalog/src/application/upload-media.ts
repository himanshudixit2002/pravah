import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadProduct, mutationMeta, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toProductDto } from './dto';
import { toMediaDrafts } from './mappers';
import { parseInput } from './validate';
import {
  UploadMediaInputSchema,
  type ProductDto,
  type UploadMediaInput,
} from '../contracts/product';
import { CatalogErrors } from '../domain/errors';

/**
 * Attaches uploaded files (ids from the files module) as product media, in display order, with
 * the flagged or first image as primary. File ids are verified through `FileLookup`.
 */
export class UploadMediaUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'files' | 'ids'>) {}

  async execute(input: UploadMediaInput, ctx: ActorContext): AsyncResult<ProductDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(UploadMediaInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadProduct(this.deps, member.value, parsed.value.productId);
    if (!loaded.ok) return loaded;
    const product = loaded.value;
    const version = requireVersion(product, parsed.value.expectedVersion);
    if (!version.ok) return version;
    const drafts = toMediaDrafts(parsed.value.media);
    const files = await this.deps.files.existing(
      member.value,
      drafts.map((m) => m.fileId),
    );
    if (!files.ok) return files;
    const missing = drafts.filter((m) => !files.value.has(m.fileId)).map((m) => m.fileId);
    if (missing.length > 0) return err(CatalogErrors.FileNotFound({ fileIds: missing }));
    const set = product.setMedia(
      drafts,
      () => this.deps.ids.next(),
      mutationMeta(ctx, this.deps.ids),
    );
    if (!set.ok) return set;
    const saved = await this.deps.products.save(product, { correlationId: ctx.correlationId });
    if (!saved.ok) return saved;
    return ok(toProductDto(saved.value));
  }
}
