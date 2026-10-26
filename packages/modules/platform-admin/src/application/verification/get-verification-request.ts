import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  GetVerificationRequestInputSchema,
  type GetVerificationRequestInput,
  type VerificationDocumentDto,
  type VerificationRequestDetailDto,
} from '../../contracts/verification';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toVerificationDto } from '../dto';
import { parseInput } from '../validate';

/**
 * One request with short-lived URLs for its documents (the document viewer). A document that can
 * no longer be signed (deleted, still uploading) is listed with its error instead of failing the
 * whole request, so the reviewer can still reject it with that reason.
 */
export class GetVerificationRequestQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'verifications' | 'documents'>) {}

  async execute(
    input: GetVerificationRequestInput,
    ctx: ActorContext,
  ): AsyncResult<VerificationRequestDetailDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(GetVerificationRequestInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.verifications.findById(parsed.value.requestId);
    if (!found.ok) return found;
    if (found.value === null) {
      return err(PlatformAdminErrors.VerificationNotFound({ requestId: parsed.value.requestId }));
    }
    const documents: VerificationDocumentDto[] = await Promise.all(
      found.value.documentFileIds.map(async (fileId) => {
        const signed = await this.deps.documents.sign(fileId, ctx);
        return signed.ok
          ? {
              fileId,
              url: signed.value.url,
              expiresAt:
                signed.value.expiresAt === null ? null : signed.value.expiresAt.toISOString(),
              error: null,
            }
          : { fileId, url: null, expiresAt: null, error: signed.error.code };
      }),
    );
    return ok({ request: toVerificationDto(found.value), documents });
  }
}
