import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as testing from './infrastructure/__contracts__';
import * as api from './index';

describe('@pravah/tax public API', () => {
  it('exposes the module name and its entry points', () => {
    expect(api.MODULE_NAME).toBe('tax');
    expect(typeof api.IndianGstCalculator).toBe('function');
    expect(typeof api.NoTaxCalculator).toBe('function');
    expect(typeof api.TaxRegimeRegistry).toBe('function');
    expect(typeof api.amountInWords).toBe('function');
    expect(typeof api.buildGstr1Summary).toBe('function');
    expect(typeof api.buildGstr3bSummary).toBe('function');
    expect(typeof api.buildHsnSummary).toBe('function');
    expect(typeof api.exportGstr1Json).toBe('function');
    expect(typeof api.createInMemoryTax).toBe('function');
    expect(typeof api.createSupabaseTax).toBe('function');
    expect(typeof api.createTaxModule).toBe('function');
    expect(typeof api.createTaxHandlers).toBe('function');
    expect(typeof api.settleGstLiability).toBe('function');
    expect(typeof api.reversalPlaceholder).toBe('function');
    expect(typeof api.requireLedgerCurrency).toBe('function');
    expect(api.LEDGER_CURRENCY).toBe('INR');
    expect(
      api.TaxInputDtoSchema.safeParse({
        supplierStateCode: '27',
        placeOfSupplyStateCode: '27',
        lines: [],
      }).success,
    ).toBe(true);
    expect(api.TAX_SQL_FUNCTIONS.ledgerUpsert).toBe('tax_ledger_upsert');
    expect(api.TAX_TABLES.ledger).toBe('gst_ledger');
  });

  it('keeps the Vitest contract suites out of the runtime entry and publishes them as /testing', () => {
    const names = Object.keys(api);
    expect(names.filter((n) => n.endsWith('Contract'))).toEqual([]);
    const Manifest = z.object({
      exports: z.record(z.string(), z.object({ types: z.string(), default: z.string() })),
    });
    const raw: unknown = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );
    const manifest = Manifest.parse(raw);
    expect(manifest.exports['./testing']).toEqual({
      types: './src/infrastructure/__contracts__/index.ts',
      default: './src/infrastructure/__contracts__/index.ts',
    });
    expect(Object.keys(testing).sort()).toEqual([
      'gstLedgerRepositoryContract',
      'hsnRepositoryContract',
      'rateScheduleRepositoryContract',
      'taxCalculatorContract',
    ]);
  });
});
