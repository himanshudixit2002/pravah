import { describe, expect, it } from 'vitest';
import { MODULE_NAME, ReportingErrors, createInMemoryReporting, handlerName } from './index';

describe('reporting module', () => {
  it('exposes its name, errors and a fully wired in-memory module', () => {
    expect(MODULE_NAME).toBe('reporting');
    expect(ReportingErrors.ReportNotFound.code).toBe('REPORT_NOT_FOUND');
    const { module } = createInMemoryReporting();
    expect(Object.keys(module.useCases)).toHaveLength(12);
    expect(Object.keys(module.queries)).toHaveLength(19);
    expect(module.handlers).toHaveLength(33);
    expect(module.handlers.every((h) => h.name === handlerName(h.event))).toBe(true);
    expect(module.registry.list().map((r) => r.id)).toEqual([
      'accounting.payables-aging',
      'campaigns.funnel',
      'customers.top-customers',
      'inventory.low-stock',
      'sales.daily-summary',
      'sales.receivables-aging',
      'sales.top-products',
    ]);
  });
});
