import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SearchBusinessesInputSchema,
  type BusinessPageDto,
  type SearchBusinessesInput,
} from '../../contracts/businesses';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toBusinessSummaryDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Business search for the console: name, slug, id or GSTIN, with status / plan / verified filters. */
export class SearchBusinessesQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'businesses'>) {}

  async execute(input: SearchBusinessesInput, ctx: ActorContext): AsyncResult<BusinessPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(SearchBusinessesInputSchema, input);
    if (!parsed.ok) return parsed;
    const { query, status, planCode, verified, businessType } = parsed.value;
    const page = await this.deps.businesses.search(
      { query: query === '' ? undefined : query, status, planCode, verified, businessType },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toBusinessSummaryDto));
  }
}
