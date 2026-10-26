import { asId, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportTable } from '../domain/report-table';
import { CsvReportRenderer } from '../infrastructure/renderers/csv-renderer';
import { testUuid } from '../infrastructure/testing/events';
import { createTestWorld } from '../infrastructure/testing/world';
import { MAX_EXPORT_ROWS } from './export-report';
import { ReportRegistry, defineReport, type ReportDefinition } from './report-registry';

const trialBalance = defineReport({
  id: 'accounting.trial-balance',
  category: 'accounting',
  title: 'Trial balance',
  parametersSchema: z.object({ asOf: z.string() }),
  requiredPermission: 'ledger.view',
  run: (params) =>
    Promise.resolve(
      ok(
        reportTable(
          [{ key: 'account', label: 'Account', type: 'text' }],
          [{ account: `Cash ${params.asOf}` }],
        ),
      ),
    ),
});

function rowsReport(id: string, rows: number): ReportDefinition {
  return defineReport({
    id,
    category: 'sales',
    title: 'Many rows',
    parametersSchema: z.object({}),
    run: () =>
      Promise.resolve(
        ok(
          reportTable(
            [{ key: 'n', label: 'N', type: 'integer' }],
            Array.from({ length: rows }, (_, n) => ({ n })),
          ),
        ),
      ),
  });
}

const throwing = defineReport({
  id: 'sales.broken',
  category: 'sales',
  title: 'Broken provider',
  parametersSchema: z.object({}),
  run: () => Promise.reject(new Error('provider exploded')),
});

describe('ReportRegistry', () => {
  it('registers once per id, checks the definition and lists in order', () => {
    const registry = new ReportRegistry();
    expect(registry.register(trialBalance).ok).toBe(true);
    const duplicate = registry.register(trialBalance);
    expect(!duplicate.ok && duplicate.error.code).toBe('REPORT_ALREADY_REGISTERED');
    const invalid = registry.register({ ...trialBalance, id: 'Not An Id' });
    expect(!invalid.ok && invalid.error.code).toBe('REPORT_DEFINITION_INVALID');
    registry.register(rowsReport('sales.many', 1));
    expect(registry.list().map((d) => d.id)).toEqual(['accounting.trial-balance', 'sales.many']);
    expect(registry.list('sales').map((d) => d.id)).toEqual(['sales.many']);
    expect(!registry.get('sales.none').ok).toBe(true);
  });

  it('describes reports with a JSON schema of their parameters, filtered by permission', async () => {
    const w = createTestWorld({ reports: [trialBalance] });
    const all = await w.module.queries.listReports.execute({}, w.ctx());
    expect(all.ok && all.value.map((r) => r.id)).toContain('accounting.trial-balance');
    const tb = all.ok ? all.value.find((r) => r.id === 'accounting.trial-balance') : undefined;
    expect(tb?.parameters).toMatchObject({
      type: 'object',
      properties: { asOf: { type: 'string' } },
    });
    expect(tb?.requiredPermission).toBe('ledger.view');
    const manager = await w.module.queries.listReports.execute(
      {},
      w.ctx({ permissions: ['report.view'] }),
    );
    expect(manager.ok && manager.value.some((r) => r.id === 'accounting.trial-balance')).toBe(
      false,
    );
    expect(manager.ok && manager.value.length).toBe(7);
  });
});

describe('RunReportUseCase', () => {
  it('runs built-in reports from the read models', async () => {
    const w = createTestWorld();
    await w.deliver(
      w.events.invoiceIssued({ invoiceId: testUuid('d1', 1) }),
      w.events.paymentRecorded(testUuid('d1', 1), 50_000),
    );
    const result = await w.module.useCases.runReport.execute(
      { reportId: 'sales.daily-summary', params: { from: '2026-10-20', to: '2026-10-21' } },
      w.ctx(),
    );
    expect(result.ok && result.value.rows).toEqual([
      expect.objectContaining({
        day: '2026-10-20',
        invoices: 1,
        total: { amount: '118000', currency: 'INR' },
      }),
      expect.objectContaining({
        day: '2026-10-21',
        collected: { amount: '50000', currency: 'INR' },
      }),
    ]);
    expect(result.ok && result.value.totals).toMatchObject({
      day: null,
      invoices: 1,
      netSales: { amount: '118000' },
    });
  });

  it('validates parameters, permissions and unknown reports', async () => {
    const w = createTestWorld({ reports: [trialBalance] });
    const bad = await w.module.useCases.runReport.execute(
      { reportId: 'sales.daily-summary', params: { from: 'x' } },
      w.ctx(),
    );
    expect(!bad.ok && bad.error.code).toBe('REPORT_PARAMS_INVALID');
    const unknown = await w.module.useCases.runReport.execute(
      { reportId: 'sales.unknown' },
      w.ctx(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('REPORT_NOT_FOUND');
    const forbidden = await w.module.useCases.runReport.execute(
      { reportId: 'accounting.trial-balance', params: { asOf: '2026-10-26' } },
      w.ctx({ permissions: ['report.view'] }),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const allowed = await w.module.useCases.runReport.execute(
      { reportId: 'accounting.trial-balance', params: { asOf: '2026-10-26' } },
      w.ctx({ permissions: ['report.view', 'ledger.view'] }),
    );
    expect(allowed.ok && allowed.value.rows).toEqual([{ account: 'Cash 2026-10-26' }]);
  });

  it('reports a throwing provider as REPORT_FAILED', async () => {
    const w = createTestWorld({ reports: [throwing] });
    const result = await w.module.useCases.runReport.execute({ reportId: 'sales.broken' }, w.ctx());
    expect(!result.ok && result.error.code).toBe('REPORT_FAILED');
  });
});

describe('saved filters', () => {
  it('saves valid parameters under a unique name and deletes only the owner’s', async () => {
    const w = createTestWorld();
    const params = { from: '2026-10-01', to: '2026-10-26' };
    const saved = await w.module.useCases.saveReportFilter.execute(
      { reportId: 'sales.daily-summary', name: ' October ', params },
      w.ctx(),
    );
    expect(saved.ok && saved.value).toMatchObject({ name: 'October', params });
    const again = await w.module.useCases.saveReportFilter.execute(
      { reportId: 'sales.daily-summary', name: 'october', params },
      w.ctx(),
    );
    expect(!again.ok && again.error.code).toBe('CONFLICT');
    const invalid = await w.module.useCases.saveReportFilter.execute(
      { reportId: 'sales.daily-summary', name: 'Bad', params: {} },
      w.ctx(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('REPORT_PARAMS_INVALID');
    const listed = await w.module.queries.listSavedFilters.execute(
      { reportId: 'sales.daily-summary' },
      w.ctx(),
    );
    expect(listed.ok && listed.value).toHaveLength(1);
    if (!saved.ok) return;
    const stranger = w.ctx({ actorId: asId<'UserId'>(testUuid('u9', 1)) });
    const notTheirs = await w.module.useCases.deleteReportFilter.execute(
      { filterId: saved.value.id },
      stranger,
    );
    expect(!notTheirs.ok && notTheirs.error.code).toBe('REPORT_FILTER_NOT_FOUND');
    expect(
      (await w.module.useCases.deleteReportFilter.execute({ filterId: saved.value.id }, w.ctx()))
        .ok,
    ).toBe(true);
  });
});

describe('schedules', () => {
  const input = {
    reportId: 'sales.daily-summary',
    name: 'Daily sales',
    params: { from: '2026-10-01', to: '2026-10-26' },
    cadence: 'daily' as const,
    hour: 8,
    recipients: ['ca@example.com'],
  };

  it('needs report.export, valid parameters and an available format', async () => {
    const w = createTestWorld({ renderers: [new CsvReportRenderer()] });
    const viewer = await w.module.useCases.scheduleReport.execute(
      input,
      w.ctx({ permissions: ['report.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const xlsx = await w.module.useCases.scheduleReport.execute(
      { ...input, format: 'xlsx' },
      w.ctx(),
    );
    expect(!xlsx.ok && xlsx.error.code).toBe('REPORT_EXPORT_FORMAT_UNAVAILABLE');
    const weekly = await w.module.useCases.scheduleReport.execute(
      { ...input, cadence: 'weekly' },
      w.ctx(),
    );
    expect(!weekly.ok && weekly.error.code).toBe('REPORT_SCHEDULE_INVALID');
    const created = await w.module.useCases.scheduleReport.execute(input, w.ctx());
    expect(created.ok && created.value).toMatchObject({
      isActive: true,
      timeZone: 'Asia/Kolkata',
      nextRunAt: '2026-10-27T02:30:00.000Z',
      version: 1,
    });
  });

  it('pauses with optimistic concurrency, lists and deletes', async () => {
    const w = createTestWorld();
    const created = await w.module.useCases.scheduleReport.execute(input, w.ctx());
    if (!created.ok) throw new Error(created.error.code);
    const stale = await w.module.useCases.setReportScheduleActive.execute(
      { scheduleId: created.value.id, active: false, expectedVersion: 7 },
      w.ctx(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const paused = await w.module.useCases.setReportScheduleActive.execute(
      { scheduleId: created.value.id, active: false, expectedVersion: 1 },
      w.ctx(),
    );
    expect(paused.ok && paused.value).toMatchObject({ isActive: false, version: 2 });
    const listed = await w.module.queries.listReportSchedules.execute(w.ctx());
    expect(listed.ok && listed.value).toHaveLength(1);
    expect(
      (
        await w.module.useCases.deleteReportSchedule.execute(
          { scheduleId: created.value.id },
          w.ctx(),
        )
      ).ok,
    ).toBe(true);
    const gone = await w.module.useCases.deleteReportSchedule.execute(
      { scheduleId: created.value.id },
      w.ctx(),
    );
    expect(!gone.ok && gone.error.code).toBe('REPORT_SCHEDULE_NOT_FOUND');
  });

  it('runs due schedules in the service context, isolating failures', async () => {
    const w = createTestWorld();
    await w.module.useCases.scheduleReport.execute(input, w.ctx());
    await w.module.useCases.scheduleReport.execute(
      { ...input, name: 'To the bounced inbox', recipients: ['bounce@example.com'] },
      w.ctx(),
    );
    w.delivery.refuse('bounce@example.com');
    const notService = await w.module.useCases.runScheduledReports.execute({}, w.ctx());
    expect(!notService.ok && notService.error.code).toBe('FORBIDDEN');
    const early = await w.module.useCases.runScheduledReports.execute({}, w.service());
    expect(early.ok && early.value.claimed).toBe(0);
    w.clock.set('2026-10-27T02:31:00.000Z');
    const run = await w.module.useCases.runScheduledReports.execute({}, w.service());
    expect(run.ok && run.value).toMatchObject({
      claimed: 2,
      delivered: 1,
      failed: [{ code: 'REPORT_DELIVERY_REFUSED' }],
    });
    expect(w.delivery.sent).toEqual([
      expect.objectContaining({
        templateKey: 'report.ready',
        recipients: ['ca@example.com'],
        format: 'csv',
        reportTitle: 'Daily sales summary',
      }),
    ]);
    expect(w.files.all()[0]?.content.startsWith('﻿Day,Invoices')).toBe(true);
    const schedules = await w.module.queries.listReportSchedules.execute(w.ctx());
    expect(schedules.ok && schedules.value.map((s) => [s.lastStatus, s.nextRunAt])).toEqual([
      ['succeeded', '2026-10-28T02:30:00.000Z'],
      ['failed', '2026-10-28T02:30:00.000Z'],
    ]);
    const rerun = await w.module.useCases.runScheduledReports.execute({}, w.service());
    expect(rerun.ok && rerun.value.claimed).toBe(0);
  });
});

describe('ExportReportUseCase', () => {
  it('stores a CSV export and records the job', async () => {
    const w = createTestWorld();
    await w.deliver(w.events.invoiceIssued({ invoiceId: testUuid('d1', 1) }));
    const result = await w.module.useCases.exportReport.execute(
      { reportId: 'sales.top-products', params: { from: '2026-10-01', to: '2026-10-26' } },
      w.ctx(),
    );
    expect(result.ok && result.value).toMatchObject({
      status: 'completed',
      rowCount: 1,
      format: 'csv',
    });
    const file =
      result.ok && result.value.fileId !== null
        ? w.files.get(asId<'FileId'>(result.value.fileId))
        : undefined;
    expect(file).toMatchObject({
      contentType: 'text/csv; charset=utf-8',
      fileName: 'sales-top-products-2026-10-26.csv',
    });
    const listed = await w.module.queries.listReportExports.execute({}, w.ctx());
    expect(listed.ok && listed.value).toHaveLength(1);
    const fetched = result.ok
      ? await w.module.queries.getReportExport.execute({ exportId: result.value.id }, w.ctx())
      : null;
    expect(fetched?.ok).toBe(true);
  });

  it('uses the mock renderers for XLSX and PDF, and refuses formats without one', async () => {
    const w = createTestWorld();
    const pdf = await w.module.useCases.exportReport.execute(
      { reportId: 'inventory.low-stock', format: 'pdf' },
      w.ctx(),
    );
    expect(pdf.ok && pdf.value.status).toBe('completed');
    expect(w.files.all()[0]?.content.startsWith('MOCK PDF EXPORT')).toBe(true);
    const csvOnly = createTestWorld({ renderers: [new CsvReportRenderer()] });
    const xlsx = await csvOnly.module.useCases.exportReport.execute(
      { reportId: 'inventory.low-stock', format: 'xlsx' },
      csvOnly.ctx(),
    );
    expect(!xlsx.ok && xlsx.error.code).toBe('REPORT_EXPORT_FORMAT_UNAVAILABLE');
  });

  it('ends the job as failed when the report is too large or the provider fails', async () => {
    const w = createTestWorld({
      reports: [rowsReport('sales.huge', MAX_EXPORT_ROWS + 1), throwing],
    });
    const huge = await w.module.useCases.exportReport.execute({ reportId: 'sales.huge' }, w.ctx());
    expect(huge.ok && huge.value).toMatchObject({
      status: 'failed',
      error: 'REPORT_EXPORT_TOO_LARGE',
      fileId: null,
    });
    const broken = await w.module.useCases.exportReport.execute(
      { reportId: 'sales.broken' },
      w.ctx(),
    );
    expect(broken.ok && broken.value.status).toBe('failed');
    const denied = await w.module.useCases.exportReport.execute(
      { reportId: 'sales.broken' },
      w.ctx({ permissions: ['report.view'] }),
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const missing = await w.module.queries.getReportExport.execute(
      { exportId: testUuid('xx', 1) },
      w.ctx(),
    );
    expect(!missing.ok && missing.error.code).toBe('REPORT_EXPORT_NOT_FOUND');
  });
});
