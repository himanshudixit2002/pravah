import {
  ok,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { GetRankingInputSchema, type GetRankingInput } from '../../contracts/dashboard';
import { todayIn } from '../../domain/calendar';
import { type DayRange } from '../../domain/period';
import { type BranchScope } from '../../domain/read-models';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { parseInput, resolveRange } from '../validate';

export type RankingDeps = Pick<ReportingDeps, 'dashboard' | 'calendar'>;

/** A validated ranking query: tenant, branch scope, date range and row limit. */
export interface RankingRequest {
  readonly organizationId: OrganizationId;
  readonly scope: BranchScope;
  readonly range: DayRange;
  readonly limit: number;
}

export function prepareRanking(
  deps: RankingDeps,
  input: GetRankingInput,
  ctx: ActorContext,
): Result<RankingRequest, DomainError> {
  const org = requireReportAccess(ctx);
  if (!org.ok) return org;
  const parsed = parseInput(GetRankingInputSchema, input);
  if (!parsed.ok) return parsed;
  const scope = resolveScope(ctx, parsed.value.branchId);
  if (!scope.ok) return scope;
  const range = resolveRange(parsed.value, todayIn(deps.calendar, ctx.clock), deps.calendar);
  if (!range.ok) return range;
  return ok({
    organizationId: org.value,
    scope: scope.value,
    range: range.value,
    limit: parsed.value.limit,
  });
}
