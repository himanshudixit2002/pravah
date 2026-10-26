import { CommonErrors, defineError, type ErrorFactory } from '@pravah/kernel';

/**
 * Stable error codes of the reporting context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 */
export const ReportingErrors = {
  ReportNotFound: defineError('REPORT_NOT_FOUND', 'This report does not exist'),
  ReportAlreadyRegistered: defineError(
    'REPORT_ALREADY_REGISTERED',
    'A report with this id is already registered',
  ),
  ReportDefinitionInvalid: defineError(
    'REPORT_DEFINITION_INVALID',
    'The report definition is invalid',
  ),
  ReportParamsInvalid: defineError('REPORT_PARAMS_INVALID', 'Some report parameters are invalid'),
  ReportFailed: defineError('REPORT_FAILED', 'The report could not be produced'),
  ExportFormatUnavailable: defineError(
    'REPORT_EXPORT_FORMAT_UNAVAILABLE',
    'This export format is not available yet',
  ),
  ExportTooLarge: defineError(
    'REPORT_EXPORT_TOO_LARGE',
    'The report has too many rows to export; narrow the filters',
  ),
  ExportNotFound: defineError('REPORT_EXPORT_NOT_FOUND', 'Export not found'),
  ScheduleNotFound: defineError('REPORT_SCHEDULE_NOT_FOUND', 'Scheduled report not found'),
  ScheduleInvalid: defineError('REPORT_SCHEDULE_INVALID', 'The delivery schedule is invalid'),
  RecipientsInvalid: defineError(
    'REPORT_RECIPIENTS_INVALID',
    'Add between 1 and 20 valid email addresses',
  ),
  FilterNotFound: defineError('REPORT_FILTER_NOT_FOUND', 'Saved filter not found'),
  FilterNameInvalid: defineError('REPORT_FILTER_NAME_INVALID', 'Use 1 to 80 characters'),
  DeliveryFailed: defineError('REPORT_DELIVERY_FAILED', 'The report could not be delivered'),
  WidgetLayoutInvalid: defineError('WIDGET_LAYOUT_INVALID', 'The dashboard layout is invalid'),
  CampaignNotFound: defineError(
    'REPORTING_CAMPAIGN_NOT_FOUND',
    'No analytics for this campaign yet',
  ),
  CurrencyMismatch: defineError(
    'REPORTING_CURRENCY_MISMATCH',
    'Amounts in different currencies cannot be added up',
  ),
  EventInvalid: defineError(
    'REPORTING_EVENT_INVALID',
    'The event cannot be projected into the read models',
  ),
  SearchQueryInvalid: defineError('REPORTING_SEARCH_QUERY_INVALID', 'Type at least 2 characters'),
  RangeInvalid: defineError('REPORTING_RANGE_INVALID', 'The date range is invalid'),
} as const;

export type ReportingErrorCode = (typeof ReportingErrors)[keyof typeof ReportingErrors]['code'];

const BY_CODE: ReadonlyMap<string, ErrorFactory<string>> = new Map(
  [...Object.values(CommonErrors), ...Object.values(ReportingErrors)].map((factory) => [
    factory.code,
    factory as ErrorFactory<string>,
  ]),
);

/** The factory for a stable code (reporting or common), used to map SQL `CODE: message` errors. */
export function reportingErrorByCode(code: string): ErrorFactory<string> | undefined {
  return BY_CODE.get(code);
}
