import { describe, expect, it } from 'vitest';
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

  it('keeps the Vitest contract suites out of the runtime entry point', () => {
    const names = Object.keys(api);
    expect(names.filter((n) => n.endsWith('Contract'))).toEqual([]);
  });
});
