import { type Result, err, ok } from '@pravah/kernel';
import { CustomerErrors } from './errors';

export interface CsvTable {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Port: RFC 4180 CSV. The default implementation is pure TypeScript; apps may swap a streaming one. */
export interface CsvCodec {
  parse(text: string): Result<CsvTable>;
  serialize(table: CsvTable): string;
}

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

/** Quotes a field when it holds a comma, quote, newline or edge whitespace; an empty field stays empty. */
export function csvField(value: string): string {
  if (value.length === 0) return '';
  return NEEDS_QUOTES.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function serializeRow(row: readonly string[]): string {
  // A single empty field is written as "" so it survives the empty-line skip on the way back.
  if (row.length === 1 && row[0] === '') return '""';
  return row.map(csvField).join(',');
}

interface ParseState {
  rows: string[][];
  row: string[];
  field: string;
  inQuotes: boolean;
  /** Set when any character was consumed on the current line (distinguishes "" from an empty line). */
  started: boolean;
}

function endField(state: ParseState): void {
  state.row.push(state.field);
  state.field = '';
}

function endRow(state: ParseState): void {
  if (state.started) {
    endField(state);
    state.rows.push(state.row);
  }
  state.row = [];
  state.field = '';
  state.started = false;
}

/** Parses CRLF or LF rows with quoted fields; blank lines are skipped. Fails on an unterminated quote. */
export function parseCsv(text: string): Result<string[][]> {
  const state: ParseState = { rows: [], row: [], field: '', inQuotes: false, started: false };
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? '';
    if (state.inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          state.field += '"';
          i += 1;
        } else state.inQuotes = false;
      } else state.field += ch;
      continue;
    }
    if (ch === '"') {
      if (state.field.length > 0) {
        return err(
          CustomerErrors.CsvInvalid({ reason: 'quote inside an unquoted field', offset: i }),
        );
      }
      state.inQuotes = true;
      state.started = true;
    } else if (ch === ',') {
      endField(state);
      state.started = true;
    } else if (ch === '\n') {
      endRow(state);
    } else if (ch === '\r') {
      endRow(state);
      if (input[i + 1] === '\n') i += 1;
    } else {
      state.field += ch;
      state.started = true;
    }
  }
  if (state.inQuotes) return err(CustomerErrors.CsvInvalid({ reason: 'unterminated quote' }));
  endRow(state);
  return ok(state.rows);
}

/** The pure RFC 4180 codec. Headers are the first row; rows may be ragged (the importer validates width). */
export const rfc4180Csv: CsvCodec = {
  parse(text) {
    const rows = parseCsv(text);
    if (!rows.ok) return rows;
    const [headers, ...body] = rows.value;
    return ok({ headers: headers ?? [], rows: body });
  },
  serialize(table) {
    const lines = [serializeRow(table.headers), ...table.rows.map(serializeRow)];
    return `${lines.join('\r\n')}\r\n`;
  },
};
