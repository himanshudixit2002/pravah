'use server';

import type { ExportProductsOutput, ImportPreviewDto, SpreadsheetFormat } from '@pravah/catalog';
import type { FilesModule } from '@pravah/files';
import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { OrgScope } from '../shared/org-slug';
import { readProductListParams, toProductFilter } from '../products/list-filters';

const FORMAT_BY_CONTENT_TYPE: Readonly<Record<string, SpreadsheetFormat>> = {
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

/** Signed URLs for reading an import back live a minute: the server fetches it at once. */
const READ_URL_TTL_SECONDS = 60;

/**
 * Reads an uploaded import file (purpose `import`, private) back from storage: its row through
 * RLS, then its bytes through a short-lived signed URL.
 */
async function readImportFile(
  files: FilesModule,
  ctx: ActorContext,
  fileId: string,
): AsyncResult<{ content: string; format: SpreadsheetFormat }> {
  const file = await files.getFile.execute({ fileId }, ctx);
  if (!file.ok) return file;
  const format = FORMAT_BY_CONTENT_TYPE[file.value.contentType];
  if (file.value.purpose !== 'import' || format === undefined) {
    return err(CommonErrors.ValidationFailed({ field: 'fileId', reason: 'not an import file' }));
  }
  const url = await files.getFileUrl.execute(
    { fileId, expiresInSeconds: READ_URL_TTL_SECONDS },
    ctx,
  );
  if (!url.ok) return url;
  const response = await fetch(url.value.url, { cache: 'no-store' });
  if (!response.ok) {
    return err(CommonErrors.Unexpected({ reason: 'import file unreadable', status: response.status }));
  }
  return ok({ content: await response.text(), format });
}

const ImportInput = OrgScope.extend({ fileId: z.uuid() });

/** Validates an uploaded spreadsheet row by row without writing anything. */
export const previewImportAction = defineAction(
  ImportInput,
  async ({ orgSlug, fileId }, { orgActor, container }): AsyncResult<ImportPreviewDto> => {
    const [actor, { catalog, files }] = await Promise.all([orgActor(orgSlug), container()]);
    const file = await readImportFile(files, actor.ctx, fileId);
    if (!file.ok) return file;
    return catalog.importProducts.execute({ ...file.value, mode: 'preview' }, actor.ctx);
  },
  { name: 'catalog.previewImport' },
);

/** Writes the import (refused while any row has errors, or beyond the plan's product limit). */
export const commitImportAction = defineAction(
  ImportInput,
  async ({ orgSlug, fileId }, { orgActor, container }): AsyncResult<ImportPreviewDto> => {
    const [actor, { catalog, files }] = await Promise.all([orgActor(orgSlug), container()]);
    const file = await readImportFile(files, actor.ctx, fileId);
    if (!file.ok) return file;
    return catalog.importProducts.execute({ ...file.value, mode: 'commit' }, actor.ctx);
  },
  { name: 'catalog.commitImport' },
);

/** The product list (with the filters in `query`) as a CSV in the import column contract. */
export const exportProductsAction = defineAction(
  OrgScope.extend({ query: z.string().max(2000) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<ExportProductsOutput> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const params = readProductListParams(Object.fromEntries(new URLSearchParams(query)));
    return catalog.exportProducts.execute(
      { format: 'csv', filter: toProductFilter(params) },
      actor.ctx,
    );
  },
  { name: 'catalog.exportProducts' },
);
