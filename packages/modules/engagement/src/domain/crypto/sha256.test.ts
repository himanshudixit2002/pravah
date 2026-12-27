import { describe, expect, it } from 'vitest';
import { fromHex, hexEquals, hmacSha256, sha256, sha256Hex, toHex, utf8 } from './sha256';

const repeat = (byte: number, length: number) => new Uint8Array(length).fill(byte);

describe('sha256 (FIPS 180-4 vectors)', () => {
  it('hashes the empty string, "abc" and the two-block NIST message', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('hashes one million "a" characters (multi-block, length above 2^20 bits)', () => {
    expect(toHex(sha256(repeat(0x61, 1_000_000)))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });
});

describe('hmacSha256 (RFC 4231 vectors)', () => {
  it('matches test cases 1, 2 and 6 (key longer than a block is hashed first)', () => {
    expect(toHex(hmacSha256(repeat(0x0b, 20), utf8('Hi There')))).toBe(
      'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    );
    expect(toHex(hmacSha256(utf8('Jefe'), utf8('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(
      toHex(
        hmacSha256(
          repeat(0xaa, 131),
          utf8('Test Using Larger Than Block-Size Key - Hash Key First'),
        ),
      ),
    ).toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54');
  });
});

describe('encoding helpers', () => {
  it('encodes UTF-8 for ASCII, Devanagari and astral characters', () => {
    expect([...utf8('A')]).toEqual([0x41]);
    expect([...utf8('é')]).toEqual([0xc3, 0xa9]);
    expect([...utf8('प्र')]).toEqual([0xe0, 0xa4, 0xaa, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xb0]);
    expect([...utf8('🎉')]).toEqual([0xf0, 0x9f, 0x8e, 0x89]);
  });

  it('round-trips hex and rejects malformed hex', () => {
    const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
    expect(toHex(bytes)).toBe('00017f80ff');
    expect(fromHex('00017f80ff')).toEqual(bytes);
    expect(fromHex('abc')).toBeNull();
    expect(fromHex('ZZ')).toBeNull();
    expect(fromHex('AB')).toBeNull();
  });

  it('compares hex strings by content and length', () => {
    expect(hexEquals('abcd', 'abcd')).toBe(true);
    expect(hexEquals('abcd', 'abce')).toBe(false);
    expect(hexEquals('abcd', 'abc')).toBe(false);
  });
});
