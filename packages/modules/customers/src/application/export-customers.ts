import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_EXPORT, type CustomersDeps } from './deps';
import { parseInput } from './parse-input';
import { CustomerErrors } from '../domain/errors';
import { EXPORT_COLUMNS, customerToExportRow } from '../domain/import';
import { type CustomerStats } from '../domain/stats';
import {
  ExportCustomersInputSchema,
  type ExportCustomersInput,
  type ExportDto,
} from '../contracts';

const PAGE_SIZE = 100;

/**
 * Streams every matching customer (with stats) into one CSV; needs `customer.export`. Free-text cells
 * are spreadsheet-safe (`spreadsheetSafe`), so a name like `=HYPERLINK(...)` opens as text.
 */
export class ExportCustomersUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: ExportCustomersInput, ctx: ActorContext): AsyncResult<ExportDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_EXPORT);
    if (!access.ok) return access;
    const parsed = parseInput(ExportCustomersInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const rows: string[][] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.deps.customers.list({
        organizationId: access.value,
        search: input.search,
        tags: input.tags,
        isB2b: input.isB2b,
        linked: input.linked,
        page: cursor === undefined ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor },
      });
      if (!page.ok) return page;
      const stats = await this.deps.stats.getMany(
        access.value,
        page.value.items.map((c) => c.id),
      );
      if (!stats.ok) return stats;
      const byId = new Map<string, CustomerStats>(stats.value.map((s) => [s.customerId, s]));
      for (const customer of page.value.items) {
        rows.push(customerToExportRow(customer.snapshot(), byId.get(customer.id) ?? null));
        if (rows.length > this.deps.config.exportMaxRows) {
          return err(CustomerErrors.ExportTooLarge({ max: this.deps.config.exportMaxRows }));
        }
      }
      if (page.value.nextCursor === null) break;
      cursor = page.value.nextCursor;
    }
    ctx.logger.info('customers exported', { count: rows.length });
    return ok({
      csv: this.deps.csv.serialize({ headers: [...EXPORT_COLUMNS], rows }),
      count: rows.length,
      generatedAt: ctx.clock.now().toISOString(),
    });
  }
}
