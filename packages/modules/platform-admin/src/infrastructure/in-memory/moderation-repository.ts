import {
  err,
  ok,
  type AsyncResult,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  isReportRateLimited,
  type ModerationCase,
  type ModerationDecision,
  type ModerationFilter,
  type NewReport,
} from '../../domain/moderation';
import {
  type AdminWriteMeta,
  type ModerationCaseRepository,
  type ModerationDecisionResult,
} from '../../domain/ports';
import { DEFAULT_GLOBAL_SETTINGS } from '../../domain/settings';
import { type InMemoryPlatformAdminDatabase } from './database';
import { keysetPage } from './keyset';

const HOUR_MS = 3_600_000;

/** `moderation_cases` with `admin_report_content` / `admin_decide_moderation` semantics. */
export class InMemoryModerationCaseRepository implements ModerationCaseRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  private withCount(c: ModerationCase): ModerationCase {
    const open = [...this.db.moderationCases.values()].filter(
      (o) => o.status === 'open' && o.subjectType === c.subjectType && o.subjectId === c.subjectId,
    ).length;
    return { ...c, openReportsForSubject: c.status === 'open' ? open : 0 };
  }

  private rateLimit(): number {
    const stored = this.db.settings.get('report_rate_limit_per_hour')?.value;
    return typeof stored === 'number' ? stored : DEFAULT_GLOBAL_SETTINGS.reportRateLimitPerHour;
  }

  fileReport(report: NewReport): AsyncResult<ModerationCase> {
    const now = this.db.now;
    if (!this.db.businesses.has(report.organizationId)) {
      return Promise.resolve(
        err(PlatformAdminErrors.BusinessNotFound({ organizationId: report.organizationId })),
      );
    }
    const mine = [...this.db.moderationCases.values()].filter(
      (c) => c.reporterUserId === report.reporterUserId,
    );
    if (
      mine.some(
        (c) =>
          c.status === 'open' &&
          c.subjectType === report.subjectType &&
          c.subjectId === report.subjectId,
      )
    ) {
      return Promise.resolve(err(PlatformAdminErrors.ReportDuplicate()));
    }
    const recent = mine.filter((c) => now.getTime() - c.createdAt.getTime() < HOUR_MS).length;
    if (isReportRateLimited(recent, this.rateLimit())) {
      return Promise.resolve(
        err(PlatformAdminErrors.ReportRateLimited({ limitPerHour: this.rateLimit() })),
      );
    }
    const filed: ModerationCase = {
      id: this.db.deps.ids.next(),
      ...report,
      status: 'open',
      decision: null,
      decisionNote: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      openReportsForSubject: 1,
    };
    this.db.moderationCases.set(filed.id, filed);
    return Promise.resolve(ok(this.withCount(filed)));
  }

  findById(id: string): AsyncResult<ModerationCase | null> {
    const found = this.db.moderationCases.get(id);
    return Promise.resolve(ok(found === undefined ? null : this.withCount(found)));
  }

  list(filter: ModerationFilter, page: PageRequest): AsyncResult<Page<ModerationCase>> {
    const status = filter.status ?? 'open';
    const rows = [...this.db.moderationCases.values()]
      .filter((c) => c.status === status)
      .filter((c) => filter.subjectType === undefined || c.subjectType === filter.subjectType)
      .filter(
        (c) => filter.organizationId === undefined || c.organizationId === filter.organizationId,
      )
      .map((c) => this.withCount(c));
    return Promise.resolve(
      keysetPage(
        rows,
        (c) => ({ at: c.createdAt, id: c.id }),
        status === 'open' ? 'asc' : 'desc',
        page,
      ),
    );
  }

  listByReporter(reporterUserId: UserId, page: PageRequest): AsyncResult<Page<ModerationCase>> {
    const rows = [...this.db.moderationCases.values()]
      .filter((c) => c.reporterUserId === reporterUserId)
      .map((c) => this.withCount(c));
    return Promise.resolve(keysetPage(rows, (c) => ({ at: c.createdAt, id: c.id }), 'desc', page));
  }

  async decide(
    decided: ModerationCase,
    decision: ModerationDecision,
    meta: AdminWriteMeta,
  ): AsyncResult<ModerationDecisionResult> {
    const current = this.db.moderationCases.get(decided.id);
    if (current === undefined)
      return err(PlatformAdminErrors.ModerationCaseNotFound({ caseId: decided.id }));
    if (current.status !== 'open') {
      return err(PlatformAdminErrors.ModerationAlreadyDecided({ caseId: decided.id }));
    }
    const siblings = [...this.db.moderationCases.values()].filter(
      (c) =>
        c.status === 'open' &&
        c.subjectType === current.subjectType &&
        c.subjectId === current.subjectId,
    );
    const isReview = current.subjectType === 'review';
    const recorded = await this.db.recordAudited({
      meta,
      action: isReview ? ADMIN_ACTIONS.reviewModerated : ADMIN_ACTIONS.moderationDecided,
      targetType: isReview ? 'review' : 'moderation_case',
      targetId: isReview ? current.subjectId : current.id,
      organizationId: current.organizationId,
      before: { status: 'open', reports: siblings.length },
      after: {
        subjectType: current.subjectType,
        subjectId: current.subjectId,
        outcome: decision.outcome,
        decision: decision.action,
        note: decision.note,
        caseIds: siblings.map((c) => c.id),
      },
    });
    if (!recorded.ok) return recorded;
    for (const c of siblings) {
      this.db.moderationCases.set(c.id, {
        ...c,
        status: decided.status,
        decision: decided.decision,
        decisionNote: decided.decisionNote,
        decidedBy: decided.decidedBy,
        decidedAt: decided.decidedAt,
      });
    }
    const stored = this.db.moderationCases.get(decided.id) ?? decided;
    return ok({ decided: this.withCount(stored), closedReports: siblings.length });
  }
}
