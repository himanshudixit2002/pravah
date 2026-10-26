import { describe, expect, it } from 'vitest';
import * as api from './index';

describe('platform-admin public API', () => {
  it('exposes its name, the ports other modules depend on and both factories', () => {
    expect(api.MODULE_NAME).toBe('platform-admin');
    for (const name of [
      'createInMemoryPlatformAdmin',
      'createSupabasePlatformAdmin',
      'createPlatformAdminModule',
      'createSupabaseRiskSignalSink',
      'createSupabaseBlocklistLookup',
      'createSupabaseReportContent',
      'createSupabaseImpersonationValidator',
      'InMemoryRiskSignalSink',
      'InMemoryBlocklistLookup',
      'SupabaseRiskSignalSink',
      'SupabaseBlocklistLookup',
      'ReportContentUseCase',
      'ModerationActionRegistry',
      'ValidateImpersonationTokenUseCase',
      'buildImpersonatedActorContext',
      'outboxAppendedBySql',
      'normalizeBlocklistValue',
    ]) {
      expect(api).toHaveProperty(name);
    }
  });

  it('wires every use case and the handlers through the in-memory factory', () => {
    const admin = api.createInMemoryPlatformAdmin();
    expect(Object.keys(admin.module.useCases)).toHaveLength(21);
    expect(Object.keys(admin.module.queries)).toHaveLength(18);
    expect(admin.module.handlers.map((h) => [h.name, h.event])).toEqual([
      [api.FOLD_MERGED_CUSTOMERS_HANDLER, 'CustomerMerged'],
    ]);
    expect(admin.module.ports.reportContent).toBe(admin.module.useCases.reportContent);
  });
});
