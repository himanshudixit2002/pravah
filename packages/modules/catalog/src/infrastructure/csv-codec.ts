import { err, ok, type Result } from '@pravah/kernel';
import { CatalogErrors } from '../domain/errors';
import { type ParsedSheet, type SpreadsheetCodec } from '../domain/ports';
import { type SpreadsheetFormat } from '../domain/types';

const QUOTE = '"';
const SEPARATOR = ',';
const NEWLINE = '\r\n';

/** Splits RFC 4180 CSV text into records; quoted fields may contain separators, quotes and newlines. */
export function parseCsv(text: string): Result<string[][]> {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const content = text.startsWith('﻿') ? text.slice(1) : text;
  while (i < content.length) {
    const ch = content[i] ?? '';
    if (quoted) {
      if (ch === QUOTE) {
        if (content[i + 1] === QUOTE) {
          field += QUOTE;
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        const next = content[i];
        if (next !== undefined && next !== SEPARATOR && next !== '\n' && next !== '\r') {
          return err(
            CatalogErrors.MalformedSpreadsheet({ position: i, reason: 'text after closing quote' }),
          );
        }
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === QUOTE) {
      if (field.length > 0) {
        return err(
          CatalogErrors.MalformedSpreadsheet({
            position: i,
            reason: 'quote inside unquoted field',
          }),
        );
      }
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === SEPARATOR) {
      record.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      i += ch === '\r' && content[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (quoted) return err(CatalogErrors.MalformedSpreadsheet({ reason: 'unterminated quote' }));
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return ok(records.filter((r) => r.some((cell) => cell.trim().length > 0)));
}

function escape(value: string): string {
  return /[",\r\n]/.test(value) ? `${QUOTE}${value.replace(/"/g, '""')}${QUOTE}` : value;
}

/** Serialises rows with the given header order; every value is written as text. */
export function serializeCsv(
  headers: readonly string[],
  rows: readonly Readonly<Record<string, string>>[],
): string {
  const lines = [headers.map(escape).join(SEPARATOR)];
  for (const row of rows) lines.push(headers.map((h) => escape(row[h] ?? '')).join(SEPARATOR));
  return `${lines.join(NEWLINE)}${NEWLINE}`;
}

/**
 * CSV implementation of the `SpreadsheetCodec` port. Headers are lower-cased and trimmed so
 * "Selling Price" and "selling_price" both map to the contract column. Excel is not supported yet:
 * TODO(later-xlsx-codec) add an xlsx adapter behind the same port.
 */
export class CsvSpreadsheetCodec implements SpreadsheetCodec {
  parse(content: string, format: SpreadsheetFormat): Result<ParsedSheet> {
    if (format !== 'csv') return err(CatalogErrors.UnsupportedFormat({ format }));
    const records = parseCsv(content);
    if (!records.ok) return records;
    const [header, ...body] = records.value;
    if (header === undefined) return ok({ headers: [], rows: [] });
    const headers = header.map(normalizeHeader);
    const rows = body.map((cells) => {
      const row: Record<string, string> = {};
      headers.forEach((key, index) => {
        if (key.length > 0) row[key] = cells[index] ?? '';
      });
      return row;
    });
    return ok({ headers, rows });
  }

  serialize(
    headers: readonly string[],
    rows: readonly Readonly<Record<string, string>>[],
    format: SpreadsheetFormat,
  ): Result<string> {
    if (format !== 'csv') return err(CatalogErrors.UnsupportedFormat({ format }));
    return ok(serializeCsv(headers, rows));
  }
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}
