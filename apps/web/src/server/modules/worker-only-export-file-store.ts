import { type ExportFileStore } from '@pravah/identity-access';
import { CommonErrors, err } from '@pravah/kernel';

/**
 * Data-export archives are built by the event worker (`ProcessDataExportJob`, service role), which
 * stores them through the files module. The web process only queues export requests, so its
 * composition refuses to write archives instead of silently keeping them in memory.
 */
export const workerOnlyExportFileStore: ExportFileStore = {
  store: () =>
    Promise.resolve(
      err(
        CommonErrors.Forbidden({ reason: 'data export archives are written by the event worker' }),
      ),
    ),
};
