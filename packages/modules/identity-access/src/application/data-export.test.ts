import { CommonErrors, err, ok, type UserId } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdentityErrors } from '../domain/errors';
import { createIdentityTestWorld, type IdentityTestWorld } from '../infrastructure/testing';
import { CompositeUserDataExporter, IDENTITY_EXPORT_SECTION } from './user-data-exporter';

describe('data export', () => {
  let world: IdentityTestWorld;
  let userId: UserId;

  beforeEach(async () => {
    world = createIdentityTestWorld();
    userId = (await world.signUp('ravi@example.com')).user.id;
    await world.ia.module.registerUser.execute(
      { method: 'password', displayName: 'Ravi', email: 'ravi@example.com' },
      world.ctxFor(userId),
    );
    await world.ia.module.recordLogin.execute(
      { supabaseSessionId: 'sess-1', platform: 'web', deviceLabel: 'Laptop' },
      world.ctxFor(userId),
    );
  });

  describe('RequestDataExportUseCase', () => {
    it('queues one job and returns the pending one on repeat', async () => {
      const first = await world.ia.module.requestDataExport.execute({}, world.ctxFor(userId));
      expect(first.ok && first.value.status).toBe('queued');
      const second = await world.ia.module.requestDataExport.execute({}, world.ctxFor(userId));
      expect(second.ok && first.ok && second.value.id === first.value.id).toBe(true);
      expect(world.ia.exportJobs.all()).toHaveLength(1);
      const anon = await world.ia.module.requestDataExport.execute({}, world.ctxFor(null));
      expect(anon.ok).toBe(false);
    });
  });

  describe('GetDataExportJobQuery and ListDataExportJobsQuery', () => {
    it('shows a job to its owner and platform admins only', async () => {
      const job = await world.ia.module.requestDataExport.execute({}, world.ctxFor(userId));
      if (!job.ok) throw new Error('setup');
      const mine = await world.ia.module.getDataExportJob.execute(
        { jobId: job.value.id },
        world.ctxFor(userId),
      );
      expect(mine.ok && mine.value.id).toBe(job.value.id);
      const other = world.ids.next<'UserId'>();
      const hidden = await world.ia.module.getDataExportJob.execute(
        { jobId: job.value.id },
        world.ctxFor(other),
      );
      expect(hidden.ok).toBe(false);
      if (!hidden.ok) expect(hidden.error.code).toBe(IdentityErrors.DataExportJobNotFound.code);
      const admin = await world.ia.module.getDataExportJob.execute(
        { jobId: job.value.id },
        world.ctxFor(other, { isPlatformAdmin: true }),
      );
      expect(admin.ok).toBe(true);
      const list = await world.ia.module.listDataExportJobs.execute({}, world.ctxFor(userId));
      expect(list.ok && list.value.map((j) => j.id)).toEqual([job.value.id]);
      const empty = await world.ia.module.listDataExportJobs.execute({}, world.ctxFor(other));
      expect(empty).toEqual({ ok: true, value: [] });
    });
  });

  describe('BuildUserExportQuery', () => {
    it('gathers this module’s rows for the caller', async () => {
      const result = await world.ia.module.buildUserExport.execute({}, world.ctxFor(userId));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.userId).toBe(userId);
      expect(result.value.generatedAt).toBe('2026-04-01T09:00:00.000Z');
      const section = result.value.sections[IDENTITY_EXPORT_SECTION] as {
        profile: { displayName: string } | null;
        sessions: { deviceLabel: string | null }[];
        dataExportJobs: unknown[];
        consentLog: unknown[];
      };
      expect(section.profile?.displayName).toBe('Ravi');
      expect(section.sessions.map((s) => s.deviceLabel)).toEqual(['Laptop']);
      expect(section.dataExportJobs).toEqual([]);
    });

    it('lets platform admins export another user and refuses everyone else', async () => {
      const other = world.ids.next<'UserId'>();
      const denied = await world.ia.module.buildUserExport.execute({ userId }, world.ctxFor(other));
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Forbidden.code);
      const allowed = await world.ia.module.buildUserExport.execute(
        { userId },
        world.ctxFor(other, { isPlatformAdmin: true }),
      );
      expect(allowed.ok && allowed.value.userId).toBe(userId);
    });

    it('includes registered contributors and fails the export when one fails', async () => {
      world.ia.exporter.register({
        key: 'orders',
        collect: (id) => Promise.resolve(ok({ orders: [], for: id })),
      });
      expect(world.ia.exporter.contributorKeys()).toEqual([IDENTITY_EXPORT_SECTION, 'orders']);
      const result = await world.ia.module.buildUserExport.execute({}, world.ctxFor(userId));
      expect(result.ok && result.value.sections.orders).toEqual({ orders: [], for: userId });

      world.ia.exporter.register({
        key: 'broken',
        collect: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      });
      const failed = await world.ia.module.buildUserExport.execute({}, world.ctxFor(userId));
      expect(failed.ok).toBe(false);
      if (!failed.ok) {
        expect(failed.error.code).toBe(IdentityErrors.ExportContributorFailed.code);
        expect(failed.error.details.contributor).toBe('broken');
      }
      expect(() =>
        world.ia.exporter.register({ key: 'orders', collect: () => Promise.resolve(ok(1)) }),
      ).toThrow(/Duplicate/);
    });

    it('starts empty when built without contributors', async () => {
      const exporter = new CompositeUserDataExporter(world.harness.clock);
      const built = await exporter.build(userId);
      expect(built).toEqual({
        ok: true,
        value: { userId, generatedAt: '2026-04-01T09:00:00.000Z', sections: {} },
      });
    });
  });

  describe('ProcessDataExportJobUseCase', () => {
    it('runs a queued job to done and stores the archive', async () => {
      const job = await world.ia.module.requestDataExport.execute({}, world.ctxFor(userId));
      if (!job.ok) throw new Error('setup');
      world.harness.clock.advance(60_000);
      const processed = await world.ia.module.processDataExportJob.execute(
        { jobId: job.value.id },
        world.serviceCtx(),
      );
      expect(processed.ok).toBe(true);
      if (!processed.ok) return;
      expect(processed.value.status).toBe('done');
      expect(processed.value.startedAt).toBe('2026-04-01T09:01:00.000Z');
      expect(processed.value.completedAt).toBe('2026-04-01T09:01:00.000Z');
      expect(processed.value.fileId).not.toBeNull();
      const file = world.ia.exportFiles.all()[0];
      expect(file?.userId).toBe(userId);
      expect(file?.contentType).toBe('application/json');
      const content = JSON.parse(file?.content ?? '{}') as { userId: string };
      expect(content.userId).toBe(userId);
      const again = await world.ia.module.processDataExportJob.execute(
        { jobId: job.value.id },
        world.serviceCtx(),
      );
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe(CommonErrors.InvalidStateTransition.code);
    });

    it('marks the job failed when a contributor fails, and is service-role only', async () => {
      const job = await world.ia.module.requestDataExport.execute({}, world.ctxFor(userId));
      if (!job.ok) throw new Error('setup');
      world.ia.exporter.register({
        key: 'broken',
        collect: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      });
      const processed = await world.ia.module.processDataExportJob.execute(
        { jobId: job.value.id },
        world.serviceCtx(),
      );
      expect(processed.ok).toBe(true);
      if (processed.ok) {
        expect(processed.value.status).toBe('failed');
        expect(processed.value.error).toContain(IdentityErrors.ExportContributorFailed.code);
      }
      const denied = await world.ia.module.processDataExportJob.execute(
        { jobId: job.value.id },
        world.ctxFor(userId),
      );
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(denied.error.code).toBe(CommonErrors.Forbidden.code);
      const missing = await world.ia.module.processDataExportJob.execute(
        { jobId: world.ids.next() },
        world.serviceCtx(),
      );
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe(IdentityErrors.DataExportJobNotFound.code);
    });
  });
});
