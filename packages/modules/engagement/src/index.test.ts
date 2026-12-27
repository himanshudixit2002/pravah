import { describe, expect, it } from 'vitest';
import * as api from './index';

describe('@pravah/engagement public API', () => {
  it('exposes the module name, the factories and the pure fairness functions', () => {
    expect(api.MODULE_NAME).toBe('engagement');
    expect(typeof api.createInMemoryEngagement).toBe('function');
    expect(typeof api.createEngagementModule).toBe('function');
    expect(typeof api.verifyDraw).toBe('function');
    expect(typeof api.runDraw).toBe('function');
    expect(api.DRAW_ALGORITHM_VERSION).toBe('pravah-draw-v1');
  });

  it('wires every handler with a unique engagement name', () => {
    const { module } = api.createInMemoryEngagement();
    const names = module.handlers.map((h) => h.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.startsWith('engagement.'))).toBe(true);
    expect(module.handlers.map((h) => h.event).sort()).toEqual([
      'CustomerMerged',
      'InvoiceIssued',
      'InvoiceIssued',
      'InvoiceVoided',
      'InvoiceVoided',
      'RewardGranted',
      'RewardRevoked',
    ]);
  });
});
