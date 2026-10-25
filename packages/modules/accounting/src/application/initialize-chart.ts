import { ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  chartTemplate,
  instantiateTemplate,
  templateKeyForBusinessType,
  type ChartTemplateKey,
} from '../domain/chart-templates';
import {
  InitializeChartInputSchema,
  type InitializeChartInput,
  type InitializeChartOutput,
} from '../contracts/accounts';
import { PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toAccountDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'ids' | 'entitlements'>;

/** Seeds the chart from a template; existing codes are kept, so calling it twice is a no-op. */
export async function initializeChart(
  deps: Pick<AccountingDeps, 'accounts' | 'settings' | 'ids'>,
  organizationId: OrganizationId,
  templateKey: ChartTemplateKey | undefined,
): AsyncResult<InitializeChartOutput> {
  const settings = await deps.settings.get(organizationId);
  if (!settings.ok) return settings;
  const key = templateKey ?? templateKeyForBusinessType(settings.value.businessType);
  const template = chartTemplate(key);
  if (!template.ok) return template;
  const records = instantiateTemplate(
    template.value,
    organizationId,
    () => deps.ids.next<'AccountId'>(),
    settings.value.currency,
  );
  const initialized = await deps.accounts.initialize(organizationId, records);
  if (!initialized.ok) return initialized;
  return ok({
    templateKey: key,
    created: initialized.value.created,
    accounts: initialized.value.accounts.map(toAccountDto),
  });
}

/**
 * `InitializeChart(orgId, templateKey)` (`ledger.post`; every plan). The `OrganizationCreated`
 * handler runs the same function with the template of the business type.
 */
export class InitializeChartUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: InitializeChartInput,
    ctx: ActorContext,
  ): AsyncResult<InitializeChartOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, null);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InitializeChartInputSchema, input);
    if (!parsed.ok) return parsed;
    return initializeChart(this.deps, orgId.value, parsed.value.templateKey);
  }
}
