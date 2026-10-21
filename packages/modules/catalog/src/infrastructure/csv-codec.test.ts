import { describe, expect, it } from 'vitest';
import { parseCsv, serializeCsv } from './csv-codec';

describe('parseCsv', () => {
  it('handles quoted separators, escaped quotes, CRLF and trailing newlines', () => {
    const parsed = parseCsv('a,b\r\n"x,1","say ""hi"""\r\n"multi\nline",2\n');
    expect(parsed).toEqual({
      ok: true,
      value: [
        ['a', 'b'],
        ['x,1', 'say "hi"'],
        ['multi\nline', '2'],
      ],
    });
  });

  it('skips blank lines and reports malformed quoting', () => {
    expect(parseCsv('a,b\n\n ,\n1,2')).toEqual({
      ok: true,
      value: [
        ['a', 'b'],
        ['1', '2'],
      ],
    });
    expect(parseCsv('a,b\nx"y,1').ok).toBe(false);
    expect(parseCsv('a,b\n"x"y,1').ok).toBe(false);
    expect(parseCsv('a,b\n"open').ok).toBe(false);
  });

  it('serialises with quoting only where needed', () => {
    expect(
      serializeCsv(
        ['a', 'b'],
        [
          { a: 'plain', b: 'has,comma' },
          { a: 'q"q', b: '' },
        ],
      ),
    ).toBe('a,b\r\nplain,"has,comma"\r\n"q""q",\r\n');
  });
});
