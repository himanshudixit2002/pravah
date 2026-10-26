import { describe, expect, it } from 'vitest';
import { DEFAULT_GLOBAL_SETTINGS } from '../domain/settings';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

describe('global settings', () => {
  it('reads the seeded defaults with versions', async () => {
    const bed = createPlatformAdminTestBed();
    const settings = await bed.module.queries.getGlobalSettings.execute({}, bed.adminCtx());
    expect(settings.ok && settings.value.values).toEqual(DEFAULT_GLOBAL_SETTINGS);
    expect(settings.ok && settings.value.meta.map((m) => [m.key, m.version, m.isPublic])).toEqual([
      ['support_email', 1, true],
      ['support_phone', 1, true],
      ['default_trial_days', 1, true],
      ['fees', 1, false],
      ['maintenance', 1, true],
      ['report_rate_limit_per_hour', 1, false],
    ]);
  });

  it('updates several settings under per-key versions and audits each', async () => {
    const bed = createPlatformAdminTestBed();
    const updated = await bed.module.useCases.updateGlobalSettings.execute(
      {
        changes: [
          { field: 'supportEmail', value: '  Help@Pravah.App ', expectedVersion: 1 },
          {
            field: 'fees',
            value: {
              marketplaceCommissionBasisPoints: 150,
              paymentProcessingBasisPoints: 199,
              fixedFee: { amount: '300', currency: 'INR' },
            },
            expectedVersion: 1,
          },
        ],
      },
      bed.adminCtx(),
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.values.supportEmail).toBe('help@pravah.app');
    expect(updated.value.values.fees.fixedFee).toEqual({ amount: '300', currency: 'INR' });
    expect(updated.value.meta.find((m) => m.field === 'fees')).toMatchObject({
      version: 2,
      updatedBy: bed.adminId,
    });
    expect(bed.audit.trail.entries.map((e) => [e.action, e.subjectId])).toEqual([
      ['platform_setting.updated', 'support_email'],
      ['platform_setting.updated', 'fees'],
    ]);
  });

  it('refuses stale versions without applying any change, and invalid values', async () => {
    const bed = createPlatformAdminTestBed();
    const stale = await bed.module.useCases.updateGlobalSettings.execute(
      {
        changes: [
          { field: 'defaultTrialDays', value: 30, expectedVersion: 1 },
          {
            field: 'maintenance',
            value: { enabled: true, message: 'Upgrade tonight' },
            expectedVersion: 7,
          },
        ],
      },
      bed.adminCtx(),
    );
    expect(stale.ok || stale.error.code).toBe('CONFLICT');
    expect(bed.db.settings.get('default_trial_days')?.value).toBe(14);
    const invalid = await Promise.all([
      bed.module.useCases.updateGlobalSettings.execute(
        { changes: [{ field: 'defaultTrialDays', value: 400, expectedVersion: 1 }] },
        bed.adminCtx(),
      ),
      bed.module.useCases.updateGlobalSettings.execute(
        { changes: [{ field: 'supportPhone', value: '98765', expectedVersion: 1 }] },
        bed.adminCtx(),
      ),
      bed.module.useCases.updateGlobalSettings.execute({ changes: [] }, bed.adminCtx()),
      bed.module.useCases.updateGlobalSettings.execute(
        {
          changes: [
            { field: 'defaultTrialDays', value: 7, expectedVersion: 1 },
            { field: 'defaultTrialDays', value: 8, expectedVersion: 1 },
          ],
        },
        bed.adminCtx(),
      ),
    ]);
    expect(invalid.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual(
      Array(4).fill('VALIDATION_FAILED'),
    );
  });

  it('serves public settings to anyone and falls back to defaults for corrupt rows', async () => {
    const bed = createPlatformAdminTestBed();
    await bed.module.useCases.updateGlobalSettings.execute(
      {
        changes: [
          {
            field: 'maintenance',
            value: { enabled: true, message: 'Back at 2am' },
            expectedVersion: 1,
          },
        ],
      },
      bed.adminCtx(),
    );
    bed.db.settings.set('support_email', {
      ...(bed.db.settings.get('support_email') ?? {
        key: 'support_email',
        isPublic: true,
        version: 1,
        updatedAt: null,
        updatedBy: null,
      }),
      value: 42,
    });
    const anonymous = await bed.module.queries.getPublicSettings.execute(
      {},
      bed.userCtx(bed.adminId, { actorId: null }),
    );
    expect(anonymous).toEqual({
      ok: true,
      value: {
        supportEmail: DEFAULT_GLOBAL_SETTINGS.supportEmail,
        supportPhone: null,
        defaultTrialDays: 14,
        maintenance: { enabled: true, message: 'Back at 2am' },
      },
    });
    expect(bed.logger.records.some((r) => r.message.includes('invalid'))).toBe(true);
  });

  it('keeps the full settings for admins', async () => {
    const bed = createPlatformAdminTestBed();
    const member = bed.kit.user();
    const denied = await bed.module.queries.getGlobalSettings.execute({}, bed.userCtx(member.id));
    expect(denied.ok || denied.error.code).toBe('FORBIDDEN');
  });
});
