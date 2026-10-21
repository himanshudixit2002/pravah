import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { csvField, parseCsv, rfc4180Csv } from './csv';

describe('rfc4180 csv', () => {
  it('parses quotes, escaped quotes, CRLF and blank lines', () => {
    const text =
      '﻿name,phone\r\n"Kumar, Ravi",9876543210\n"say ""hi""",\r\n\r\nplain,"multi\nline"\n';
    const r = rfc4180Csv.parse(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.headers).toEqual(['name', 'phone']);
    expect(r.value.rows).toEqual([
      ['Kumar, Ravi', '9876543210'],
      ['say "hi"', ''],
      ['plain', 'multi\nline'],
    ]);
  });

  it('rejects malformed input', () => {
    expect(parseCsv('a,"b').ok).toBe(false);
    expect(parseCsv('a,b"c').ok).toBe(false);
    expect(parseCsv('')).toEqual({ ok: true, value: [] });
    expect(rfc4180Csv.parse('').ok && rfc4180Csv.parse('')).toMatchObject({
      value: { headers: [], rows: [] },
    });
  });

  it('quotes only when needed', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('')).toBe('');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField(' lead')).toBe('" lead"');
    expect(csvField('q"x')).toBe('"q""x"');
    expect(rfc4180Csv.serialize({ headers: ['a'], rows: [['']] })).toBe('a\r\n""\r\n');
  });

  it('round-trips any table (property)', () => {
    const cell = fc.string({ maxLength: 12 });
    const width = fc.integer({ min: 1, max: 5 });
    fc.assert(
      fc.property(
        width.chain((w) =>
          fc.record({
            headers: fc.array(cell, { minLength: w, maxLength: w }),
            rows: fc.array(fc.array(cell, { minLength: w, maxLength: w }), { maxLength: 8 }),
          }),
        ),
        (table) => {
          const text = rfc4180Csv.serialize(table);
          const back = rfc4180Csv.parse(text);
          expect(back.ok).toBe(true);
          if (!back.ok) return;
          expect(back.value.headers).toEqual(table.headers);
          expect(back.value.rows).toEqual(table.rows);
        },
      ),
      { numRuns: 300 },
    );
  });
});
