import { ok, type DomainError, type Result } from '@pravah/kernel';
import { tableToCsv } from '../../domain/csv';
import { type RenderedReport, type ReportRenderer } from '../../domain/ports';
import { type ReportTable } from '../../domain/report-table';

/**
 * Spreadsheets detect UTF-8 (₹, Hindi product names) only with a byte order mark, so the file
 * starts with one; every CSV reader strips it.
 */
const UTF8_BOM = '﻿';

/** RFC 4180 CSV with spreadsheet-formula neutralisation for text columns. */
export class CsvReportRenderer implements ReportRenderer {
  readonly format = 'csv' as const;

  render(table: ReportTable): Result<RenderedReport, DomainError> {
    return ok({
      content: UTF8_BOM + tableToCsv(table),
      contentType: 'text/csv; charset=utf-8',
      extension: 'csv',
    });
  }
}
