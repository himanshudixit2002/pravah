import 'server-only';
import { type ModerationCaseDto, type ModerationPageDto } from '@pravah/platform-admin';
import { readTableState, toUrlSearchParams } from '@/components/data-table/url-state';
import {
  MODERATION_FILTER_KEYS,
  moderationFilters,
  moderationQueueInput,
  uuidParam,
  type ModerationFilters,
} from '../model/filters';
import { firstParam, type SearchParamsRecord } from '../shared/search-params';
import { loadAdminScope, valueOrFail } from '../server/scope';

export interface ModerationPageData {
  readonly page: ModerationPageDto;
  readonly filters: ModerationFilters;
  /** The report the drawer shows (`?case=<id>`), when it is on this page. */
  readonly selectedId: string | undefined;
  readonly selected: ModerationCaseDto | undefined;
}

/** The queue for the URL's content type, status and business filters. */
export async function loadModerationPage(query: SearchParamsRecord): Promise<ModerationPageData> {
  const { platformAdmin, ctx } = await loadAdminScope();
  const state = readTableState(toUrlSearchParams(query), MODERATION_FILTER_KEYS);
  const page = valueOrFail(
    await platformAdmin.queries.listModerationQueue.execute(moderationQueueInput(state), ctx),
  );
  const selectedId = uuidParam(firstParam(query.case));
  return {
    page,
    filters: moderationFilters(state),
    selectedId,
    selected: page.items.find((report) => report.id === selectedId),
  };
}
