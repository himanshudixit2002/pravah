import { unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type SpreadsheetCodec } from '../../domain/ports';

export const spreadsheetCodecContract: ContractSuite<SpreadsheetCodec> = (factory) => {
  it('round-trips headers and rows through CSV, quoting as needed', async () => {
    const codec = await factory();
    const headers = ['sku', 'name', 'description'];
    const rows = [
      { sku: 'A-1', name: 'Plain', description: '' },
      { sku: 'B,2', name: 'Has "quotes"', description: 'line one\nline two' },
    ];
    const text = unwrapOrThrow(codec.serialize(headers, rows, 'csv'));
    const parsed = unwrapOrThrow(codec.parse(text, 'csv'));
    expect(parsed.headers).toEqual(headers);
    expect(parsed.rows).toEqual(rows);
  });

  it('normalises header spelling and tolerates ragged rows and a BOM', async () => {
    const codec = await factory();
    const parsed = unwrapOrThrow(
      codec.parse('﻿ SKU , Selling Price,Tax-Rate\r\nA,10\r\n\r\nB,20,5\r\n', 'csv'),
    );
    expect(parsed.headers).toEqual(['sku', 'selling_price', 'tax_rate']);
    expect(parsed.rows).toEqual([
      { sku: 'A', selling_price: '10', tax_rate: '' },
      { sku: 'B', selling_price: '20', tax_rate: '5' },
    ]);
    expect(unwrapOrThrow(codec.parse('', 'csv'))).toEqual({ headers: [], rows: [] });
  });

  it('reports malformed input and unsupported formats as domain errors', async () => {
    const codec = await factory();
    const broken = codec.parse('sku,name\n"unterminated,x\n', 'csv');
    expect(!broken.ok && broken.error.code).toBe('CATALOG_MALFORMED_SPREADSHEET');
    const xlsx = codec.parse('anything', 'xlsx');
    expect(!xlsx.ok && xlsx.error.code).toBe('CATALOG_UNSUPPORTED_FORMAT');
    const out = codec.serialize(['a'], [], 'xlsx');
    expect(!out.ok && out.error.code).toBe('CATALOG_UNSUPPORTED_FORMAT');
  });
};
