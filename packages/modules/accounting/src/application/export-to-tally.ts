import {
  ensureFeature,
  err,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type Journal } from '../domain/journal';
import {
  ExportToTallyInputSchema,
  type ExportToTallyInput,
  type ExportedFileDto,
} from '../contracts/export';
import { FEATURES, requireView } from './access';
import { type AccountingDeps } from './deps';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'journals' | 'settings' | 'exporters' | 'entitlements'
>;

const PAGE = 100;

/**
 * Exports the posted journals of a date range through the registered `AccountingExportAdapter`
 * (`ledger.view`, `accounting.full`). Tally XML ships today; other packages register their adapter.
 */
export class ExportToTallyUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ExportToTallyInput, ctx: ActorContext): AsyncResult<ExportedFileDto> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const entitled = await ensureFeature(this.deps.entitlements, orgId.value, FEATURES.full);
    if (!entitled.ok) return entitled;
    const parsed = parseInput(ExportToTallyInputSchema, input);
    if (!parsed.ok) return parsed;
    const exporter = this.deps.exporters.find((e) => e.format === parsed.value.format);
    if (!exporter)
      return err(
        AccountingErrors.ExportFailed({ format: parsed.value.format, reason: 'no adapter' }),
      );
    const accounts = await this.deps.accounts.list(orgId.value, { includeInactive: true });
    if (!accounts.ok) return accounts;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const from = isoDate(parsed.value.from);
    const to = isoDate(parsed.value.to);
    const journals: Journal[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.deps.journals.list(
        orgId.value,
        { from, to },
        cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
      );
      if (!page.ok) return page;
      journals.push(...page.value.items.filter((j) => j.isPosted()));
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
    // Pages come newest first; Tally imports in voucher order.
    journals.sort(
      (a, b) =>
        a.journalDate.localeCompare(b.journalDate) ||
        (a.number ?? '').localeCompare(b.number ?? ''),
    );
    const file = exporter.export({
      organizationId: orgId.value,
      organizationName: settings.value.organizationName,
      accounts: accounts.value,
      journals,
      from,
      to,
    });
    if (!file.ok) return file;
    return ok({
      format: file.value.format,
      fileName: file.value.fileName,
      mediaType: file.value.mediaType,
      content: file.value.content,
      journalCount: file.value.journalCount,
    });
  }
}
