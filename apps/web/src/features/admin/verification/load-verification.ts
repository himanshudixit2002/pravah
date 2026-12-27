import 'server-only';
import {
  type VerificationPageDto,
  type VerificationRequestDto,
} from '@pravah/platform-admin';
import { readTableState, toUrlSearchParams } from '@/components/data-table/url-state';
import {
  VERIFICATION_FILTER_KEYS,
  verificationQueueInput,
  verificationStatusFilter,
  type VerificationStatusFilter,
} from '../model/filters';
import { type SearchParamsRecord } from '../shared/search-params';
import { adminPaths } from '../shared/paths';
import { loadAdminScope, valueOrFail } from '../server/scope';
import { type ReviewDocument } from './document-viewer';

export interface VerificationQueueData {
  readonly page: VerificationPageDto;
  readonly status: VerificationStatusFilter;
}

/** The queue for the URL's status filter (pending first, oldest first). */
export async function loadVerificationQueue(
  query: SearchParamsRecord,
): Promise<VerificationQueueData> {
  const { platformAdmin, ctx } = await loadAdminScope();
  const state = readTableState(toUrlSearchParams(query), VERIFICATION_FILTER_KEYS);
  const page = await platformAdmin.queries.listVerificationQueue.execute(
    verificationQueueInput(state),
    ctx,
  );
  return { page: valueOrFail(page), status: verificationStatusFilter(state) };
}

export interface VerificationReviewData {
  readonly request: VerificationRequestDto;
  readonly documents: readonly ReviewDocument[];
}

/**
 * One request with its documents: signed short-lived URLs from platform-admin (a document that
 * could not be signed comes back with its error) and each file's name and type from the files
 * module, which lets platform admins read any file's metadata.
 */
export async function loadVerificationReview(requestId: string): Promise<VerificationReviewData> {
  const { platformAdmin, container, ctx } = await loadAdminScope();
  const detail = valueOrFail(
    await platformAdmin.queries.getVerificationRequest.execute({ requestId }, ctx),
    adminPaths.verificationRequest(requestId),
  );
  const files = await Promise.all(
    detail.documents.map((document) =>
      container.files.getFile.execute({ fileId: document.fileId }, ctx),
    ),
  );
  return {
    request: detail.request,
    documents: detail.documents.map((document, index) => {
      const file = files[index];
      const meta = file?.ok ? file.value : null;
      return {
        fileId: document.fileId,
        url: document.url,
        expiresAt: document.expiresAt,
        fileName: meta?.fileName ?? null,
        contentType: meta?.contentType ?? null,
      };
    }),
  };
}
