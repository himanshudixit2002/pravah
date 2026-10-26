import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { Announcement } from '../../domain/announcement';
import {
  type AnnouncementListOptions,
  type AnnouncementRepository,
  type PublicAnnouncement,
} from '../../domain/ports';
import { type AnnouncementId } from '../../domain/types';
import {
  FUNCTIONS,
  RowShapeInvalid,
  TABLES,
  asMarketplaceClientLike,
  many,
  one,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import { cursorJson, newestFirstFilter, pageFromKeyed } from './paging';
import {
  ANNOUNCEMENT_COLUMNS,
  AnnouncementRowSchema,
  PublicAnnouncementRowSchema,
  announcementToRow,
  toAnnouncementProps,
  toPublicAnnouncement,
} from './rows-content';

/**
 * Drafts and schedules are direct writes under RLS (the guard trigger refuses publication);
 * publishing is `marketplace_publish_announcement` (consent, caps, cooldown, log, event).
 */
export class SupabaseAnnouncementRepository implements AnnouncementRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async insert(announcement: Announcement): AsyncResult<Announcement> {
    const row = await one(
      this.db
        .from(TABLES.announcements)
        .insert(announcementToRow(announcement.props))
        .select(ANNOUNCEMENT_COLUMNS)
        .maybeSingle(),
      AnnouncementRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return err(RowShapeInvalid({ reason: 'insert returned no row' }));
    return ok(Announcement.rehydrate(toAnnouncementProps(row.value)));
  }

  async save(announcement: Announcement): AsyncResult<Announcement> {
    const p = announcement.props;
    const { id: _id, organization_id: _org, ...changes } = announcementToRow(p);
    const row = await one(
      this.db
        .from(TABLES.announcements)
        .update(changes)
        .eq('id', p.id)
        .eq('organization_id', p.organizationId)
        .eq('version', p.version)
        .select(ANNOUNCEMENT_COLUMNS)
        .maybeSingle(),
      AnnouncementRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(CommonErrors.Conflict({ record: 'announcement', expected: p.version }));
    return ok(Announcement.rehydrate(toAnnouncementProps(row.value)));
  }

  async findById(
    organizationId: OrganizationId,
    id: AnnouncementId,
  ): AsyncResult<Announcement | null> {
    const row = await one(
      this.db
        .from(TABLES.announcements)
        .select(ANNOUNCEMENT_COLUMNS)
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      AnnouncementRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Announcement.rehydrate(toAnnouncementProps(row.value)));
  }

  async list(
    organizationId: OrganizationId,
    options: AnnouncementListOptions,
  ): AsyncResult<Page<Announcement>> {
    let query = this.db
      .from(TABLES.announcements)
      .select(ANNOUNCEMENT_COLUMNS)
      .eq('organization_id', organizationId);
    if (options.status !== undefined) query = query.eq('status', options.status);
    const after = newestFirstFilter(options.page, 'created_at', 'id');
    if (after !== null) query = query.or(after);
    const rows = await many(
      query
        .order('created_at', { ascending: false })
        .order('id')
        .limit(options.page.limit + 1),
      AnnouncementRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: Announcement.rehydrate(toAnnouncementProps(r)),
          n: r.created_at.getTime(),
          t: null,
          id: r.id,
        })),
        options.page.limit,
      ),
    );
  }

  async publish(announcement: Announcement): AsyncResult<Announcement> {
    const row = await one(
      this.db.rpc(FUNCTIONS.publishAnnouncement, {
        p_announcement_id: announcement.id,
        p_expected_version: announcement.props.version,
        p_correlation_id: null,
      }),
      AnnouncementRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(RowShapeInvalid({ reason: `${FUNCTIONS.publishAnnouncement} returned no row` }));
    return ok(Announcement.rehydrate(toAnnouncementProps(row.value)));
  }

  async listDue(now: Date, limit: number): AsyncResult<Announcement[]> {
    const rows = await many(
      this.db
        .from(TABLES.announcements)
        .select(ANNOUNCEMENT_COLUMNS)
        .eq('status', 'scheduled')
        .lte('scheduled_for', now.toISOString())
        .order('scheduled_for')
        .order('id')
        .limit(limit),
      AnnouncementRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Announcement.rehydrate(toAnnouncementProps(r))));
  }

  listPublic(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicAnnouncement>> {
    return this.feed(FUNCTIONS.publicAnnouncements, { p_org: organizationId }, page);
  }

  feedForUser(_userId: UserId, page: PageRequest): AsyncResult<Page<PublicAnnouncement>> {
    // the session's user: marketplace_followers_feed reads auth.uid()
    return this.feed(FUNCTIONS.followersFeed, {}, page);
  }

  private async feed(
    fn: string,
    args: Record<string, unknown>,
    page: PageRequest,
  ): AsyncResult<Page<PublicAnnouncement>> {
    const rows = await many(
      this.db.rpc(fn, { ...args, p_limit: page.limit + 1, p_cursor: cursorJson(page) }),
      PublicAnnouncementRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: toPublicAnnouncement(r),
          n: r.sort_num,
          t: null,
          id: r.id,
        })),
        page.limit,
      ),
    );
  }
}
