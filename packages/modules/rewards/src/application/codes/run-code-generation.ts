import { ok, type ActorContext, type AsyncResult, type DomainError, type Result } from '@pravah/kernel';
import { nextChunkSize, type CodeJobProps } from '../../domain/code-job';
import { toCsv } from '../../domain/csv';
import { type GeneratedCode, type WriteMeta } from '../../domain/ports';
import { encodeVoucherQr, voucherQrMessage } from '../../domain/qr';
import { RunCodeJobsInputSchema, type RunCodeJobsInput } from '../../contracts/codes';
import { metaOf, requireService } from '../access';
import { type RewardsDeps } from '../deps';
import { parseInput } from '../validate';

type Deps = Pick<RewardsDeps, 'codeJobs' | 'vouchers' | 'coupons' | 'codes' | 'qrSigner' | 'codeExports' | 'ids' | 'config'>;

/**
 * The bulk code worker (service role): mints each queued job in chunks of 1,000 (collisions skipped by
 * the unique index and topped up on the next chunk), then exports the codes as CSV through files and
 * marks the job completed. A run handles at most `jobChunksPerRun` chunks per job so it stays short;
 * the next run continues where it stopped.
 */
export class RunCodeGenerationUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: RunCodeJobsInput, ctx: ActorContext): AsyncResult<{ readonly processed: number; readonly completed: number }> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(RunCodeJobsInputSchema, input);
    if (!parsed.ok) return parsed;
    const jobs = await this.deps.codeJobs.listRunnable(parsed.value.maxJobs);
    if (!jobs.ok) return jobs;
    let completed = 0;
    for (const job of jobs.value) {
      const result = await this.run(job, metaOf(ctx));
      if (!result.ok) {
        ctx.logger.error('rewards.code_job_failed', { jobId: job.id, code: result.error.code });
        await this.deps.codeJobs.save(
          { ...job, status: 'failed', error: `${result.error.code}: ${result.error.message}`, updatedAt: ctx.clock.now() },
          metaOf(ctx),
        );
        continue;
      }
      if (result.value.status === 'completed') completed += 1;
    }
    return ok({ processed: jobs.value.length, completed });
  }

  private async run(start: CodeJobProps, meta: WriteMeta): AsyncResult<CodeJobProps> {
    let job: CodeJobProps = { ...start, status: 'running', updatedAt: meta.at };
    for (let chunk = 0; chunk < this.deps.config.jobChunksPerRun; chunk += 1) {
      const size = nextChunkSize(job);
      if (size === 0) break;
      const codes = await this.mint(job, size);
      const inserted =
        job.kind === 'voucher'
          ? await this.deps.vouchers.insertGenerated(job, codes, meta)
          : await this.deps.coupons.insertGenerated(job, codes, meta);
      if (!inserted.ok) return inserted;
      job = { ...job, generated: job.generated + inserted.value.length, updatedAt: meta.at };
    }
    if (job.generated >= job.count) {
      const exported = await this.export(job);
      if (!exported.ok) return exported;
      job = { ...job, status: 'completed', fileId: exported.value, completedAt: meta.at, updatedAt: meta.at };
    }
    return this.deps.codeJobs.save(job, meta);
  }

  private async mint(job: CodeJobProps, size: number): Promise<GeneratedCode[]> {
    const out: GeneratedCode[] = [];
    for (let i = 0; i < size; i += 1) {
      const id = this.deps.ids.next();
      const code = this.deps.codes.generate({ prefix: job.prefix, length: job.length });
      const qrSignature = job.kind === 'voucher' ? await this.deps.qrSigner.sign(voucherQrMessage(job.organizationId, id)) : null;
      out.push({ id, code, qrSignature });
    }
    return out;
  }

  /** `code,value,expires_at,qr_payload` for vouchers; `code,expires_at` for coupons. */
  private async export(job: CodeJobProps): Promise<Result<string, DomainError>> {
    let rows: string[][];
    if (job.kind === 'voucher') {
      const vouchers = await this.deps.vouchers.listForJob(job.organizationId, job.id);
      if (!vouchers.ok) return vouchers;
      rows = [
        ['code', 'value', 'expires_at', 'qr_payload'],
        ...vouchers.value.map((v) => [
          v.code,
          v.value?.toMajorString() ?? '',
          v.expiresAt?.toISOString() ?? '',
          v.qrSignature === null ? '' : encodeVoucherQr(v.organizationId, v.id, v.qrSignature),
        ]),
      ];
    } else {
      const coupons = await this.deps.coupons.listForJob(job.organizationId, job.id);
      if (!coupons.ok) return coupons;
      rows = [['code', 'expires_at'], ...coupons.value.map((c) => [c.code, c.expiresAt?.toISOString() ?? ''])];
    }
    return this.deps.codeExports.store(job.organizationId, job.id, `codes-${job.id}.csv`, toCsv(rows));
  }
}
