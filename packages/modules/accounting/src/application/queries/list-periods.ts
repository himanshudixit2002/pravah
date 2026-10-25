import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../../domain/dates';
import { type FiscalYearId } from '../../domain/ids';
import { EmptyInputSchema, type EmptyInput } from '../../contracts/common';
import {
  EnsurePeriodInputSchema,
  ListPeriodsInputSchema,
  type EnsurePeriodInput,
  type FiscalYearDto,
  type ListPeriodsInput,
  type PeriodDto,
} from '../../contracts/periods';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toFiscalYearDto, toPeriodDto } from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<AccountingDeps, 'periods' | 'settings'>;

export class ListFiscalYearsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<readonly FiscalYearDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const years = await this.deps.periods.listFiscalYears(orgId.value);
    if (!years.ok) return years;
    return ok(years.value.map(toFiscalYearDto));
  }
}

export class ListPeriodsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ListPeriodsInput, ctx: ActorContext): AsyncResult<readonly PeriodDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListPeriodsInputSchema, input);
    if (!parsed.ok) return parsed;
    const periods = await this.deps.periods.listPeriods(
      orgId.value,
      parsed.value.fiscalYearId as FiscalYearId | undefined,
    );
    if (!periods.ok) return periods;
    return ok(periods.value.map(toPeriodDto));
  }
}

/** Creates the fiscal year (and its months) for a date when missing, so pickers always have one. */
export class EnsurePeriodQuery {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: EnsurePeriodInput,
    ctx: ActorContext,
  ): AsyncResult<{ fiscalYear: FiscalYearDto; period: PeriodDto }> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EnsurePeriodInputSchema, input);
    if (!parsed.ok) return parsed;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const ensured = await this.deps.periods.ensurePeriodFor(
      orgId.value,
      isoDate(parsed.value.date),
      settings.value.fiscalYearStartMonth,
    );
    if (!ensured.ok) return ensured;
    return ok({
      fiscalYear: toFiscalYearDto(ensured.value.fiscalYear),
      period: toPeriodDto(ensured.value.period),
    });
  }
}
