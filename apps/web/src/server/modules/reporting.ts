import { type FilesModule } from '@pravah/files';
import { createSupabaseReporting, type ReportingModule } from '@pravah/reporting';
import { type Platform } from '../platform';
import {
  FilesReportFileStore,
  workerOnlyReportDelivery,
  type OrganizationContextResolver,
} from './report-files';
import { type RequestClients } from './types';

/**
 * reporting on the member's RLS client (every read function scopes by membership and
 * `report.view`, search by each kind's view permission). Exports go to the organization's private
 * files through the files module, as the member who exported; scheduled delivery is the worker's.
 * CSV is the only export format so far; `cashPosition` stays unset until accounting offers a
 * ledger source (the cash-and-bank KPI then says "no source").
 */
export function wireReporting(
  clients: RequestClients,
  platform: Platform,
  files: FilesModule,
  contextFor: OrganizationContextResolver,
): ReportingModule {
  return createSupabaseReporting({
    supabase: clients.user,
    files: new FilesReportFileStore({ files, storage: clients.service, contextFor }),
    delivery: workerOnlyReportDelivery,
    clock: platform.clock,
    ids: platform.ids,
  }).module;
}
