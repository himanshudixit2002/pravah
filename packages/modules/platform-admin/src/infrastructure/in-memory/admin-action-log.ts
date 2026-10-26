import { ok, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import {
  type AdminActionFilter,
  type NewAdminAction,
  type PlatformAdminAction,
} from '../../domain/admin-action';
import { type AdminActionLog, type AdminWriteMeta } from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';
import { keysetPage } from './keyset';

/** The in-memory `platform_admin_actions` (`admin_log_action` for actions audited elsewhere). */
export class InMemoryAdminActionLog implements AdminActionLog {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  record(action: NewAdminAction, meta: AdminWriteMeta): AsyncResult<PlatformAdminAction> {
    return Promise.resolve(
      ok(
        this.db.appendAction(
          {
            meta,
            action: action.action,
            targetType: action.targetType,
            targetId: action.targetId,
            organizationId: action.organizationId,
            after: action.details,
          },
          null,
        ),
      ),
    );
  }

  list(filter: AdminActionFilter, page: PageRequest): AsyncResult<Page<PlatformAdminAction>> {
    const rows = this.db.adminActions.filter(
      (a) =>
        (filter.adminUserId === undefined || a.adminUserId === filter.adminUserId) &&
        (filter.organizationId === undefined || a.organizationId === filter.organizationId) &&
        (filter.actionPrefix === undefined || a.action.startsWith(filter.actionPrefix)),
    );
    return Promise.resolve(keysetPage(rows, (a) => ({ at: a.at, id: a.id }), 'desc', page));
  }
}
