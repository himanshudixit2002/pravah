import { type Id } from '@pravah/kernel';

/**
 * Identifiers this context creates. Read models store the ids of other contexts' records
 * (invoices, products, campaigns, draws, ...) as plain UUID strings: reporting never joins their
 * tables, so a branded type would add ceremony without protection.
 */
export type ReportExportId = Id<'ReportExportId'>;
export type ReportScheduleId = Id<'ReportScheduleId'>;
export type SavedFilterId = Id<'SavedFilterId'>;
/** A `files` row owned by the files module; reporting only stores the id. */
export type FileId = Id<'FileId'>;
