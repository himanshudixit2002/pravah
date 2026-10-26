import { err, type Result } from '@pravah/kernel';
import { type ParsedStatementRow } from '../../domain/bank';
import { AccountingErrors } from '../../domain/errors';
import { type StatementFileFormat, type StatementParser } from '../../domain/ports';
import { parseStatementCsv, type StatementColumnMapping } from '../../domain/statement-csv';

/** CSV exports from Indian banks (date, narration, debit, credit, balance, or a signed amount). */
export class CsvStatementParser implements StatementParser {
  readonly formats: readonly StatementFileFormat[] = ['csv'];

  parse(input: {
    content: string;
    format: StatementFileFormat;
    currency: string;
    columns?: StatementColumnMapping | undefined;
  }): Result<readonly ParsedStatementRow[]> {
    if (input.format !== 'csv')
      return err(AccountingErrors.StatementFormatUnsupported({ format: input.format }));
    return parseStatementCsv(input.content, input.currency, input.columns ?? {});
  }
}

/**
 * TODO(later-excel-statements): parse .xlsx exports (SheetJS or a Deno-compatible reader) into the
 * same rows. Until then the port answers `StatementFormatUnsupported` so the UI can say so.
 */
export class UnsupportedExcelStatementParser implements StatementParser {
  readonly formats: readonly StatementFileFormat[] = ['xlsx'];

  parse(input: {
    content: string;
    format: StatementFileFormat;
    currency: string;
  }): Result<readonly ParsedStatementRow[]> {
    return err(AccountingErrors.StatementFormatUnsupported({ format: input.format }));
  }
}
