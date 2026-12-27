import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { type ReferralId } from '../../domain/ids';
import { type ReferralListQuery, type ReferralRepository } from '../../domain/ports';
import { Referral, type ReferralCodeProps } from '../../domain/referral/referral';
import { cursorOf, parseCursor } from '../cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
  type SupabaseResponse,
} from './client';
import {
  CodeRowSchema,
  ReferralRowSchema,
  referralToJson,
  toCodeProps,
  toReferralProps,
} from './rows';

/** Referrals: codes member- or customer-side; applying and every status change server-side. */
export class SupabaseReferralRepository implements ReferralRepository {
  constructor(
    private readonly session: SupabaseLike,
    private readonly service: SupabaseLike,
  ) {}

  private async referral(query: PromiseLike<SupabaseResponse>): AsyncResult<Referral> {
    const row = await fetchOne(query, ReferralRowSchema);
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no referral returned' }))
      : ok(Referral.rehydrate(toReferralProps(row.value)));
  }

  private async count(query: PromiseLike<SupabaseResponse>): AsyncResult<number> {
    const rows = await fetchMany(query, ReferralRowSchema);
    return rows.ok ? ok(rows.value.length) : rows;
  }

  async findCodeForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<ReferralCodeProps | null> {
    const row = await fetchOne(
      this.session
        .from(T.codes)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('customer_id', customerId)
        .maybeSingle(),
      CodeRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toCodeProps(row.value));
  }

  async findCode(code: string): AsyncResult<ReferralCodeProps | null> {
    const row = await fetchOne(
      this.service.from(T.codes).select('*').eq('code', code).maybeSingle(),
      CodeRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toCodeProps(row.value));
  }

  async insertCode(code: ReferralCodeProps): AsyncResult<ReferralCodeProps> {
    const row = await fetchOne(
      this.session.rpc(FN.createReferralCode, {
        p_org: code.organizationId,
        p_customer: code.customerId,
        p_code_id: code.id,
        p_code: code.code,
        p_device_id: code.deviceId,
      }),
      CodeRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no code returned' }))
      : ok(toCodeProps(row.value));
  }

  async findById(organizationId: OrganizationId, id: ReferralId): AsyncResult<Referral | null> {
    const row = await fetchOne(
      this.service
        .from(T.referrals)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ReferralRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Referral.rehydrate(toReferralProps(row.value)));
  }

  async findForReferred(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<Referral | null> {
    const row = await fetchOne(
      this.service
        .from(T.referrals)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('referred_customer_id', customerId)
        .maybeSingle(),
      ReferralRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Referral.rehydrate(toReferralProps(row.value)));
  }

  countDeviceReferrals(
    organizationId: OrganizationId,
    deviceId: string,
    since: Date,
  ): AsyncResult<number> {
    return this.count(
      this.service
        .from(T.referrals)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('referred_device_id', deviceId)
        .gte('created_at', since.toISOString()),
    );
  }

  countForReferrer(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number> {
    return this.count(
      this.service
        .from(T.referrals)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('referrer_customer_id', customerId)
        .in('status', ['pending', 'qualified', 'rewarded']),
    );
  }

  insert(referral: Referral): AsyncResult<Referral> {
    return this.referral(
      this.service.rpc(FN.applyReferral, { p_referral: referralToJson(referral.snapshot()) }),
    );
  }

  qualify(referral: Referral): AsyncResult<Referral> {
    return this.referral(
      this.service.rpc(FN.qualifyReferral, {
        p_referral_id: referral.id,
        p_invoice_id: referral.snapshot().qualifyingInvoiceId,
      }),
    );
  }

  reject(referral: Referral): AsyncResult<Referral> {
    const r = referral.snapshot();
    return this.referral(
      this.service.rpc(FN.rejectReferral, {
        p_referral_id: r.id,
        p_flags: [...r.fraudFlags],
        p_reason: r.rejectReason,
      }),
    );
  }

  markRewarded(referral: Referral): AsyncResult<Referral> {
    return this.referral(this.service.rpc(FN.markReferralRewarded, { p_referral_id: referral.id }));
  }

  async list(query: ReferralListQuery): AsyncResult<Page<Referral>> {
    const cursor = parseCursor(query.page.cursor);
    if (!cursor.ok) return cursor;
    let q = this.session.from(T.referrals).select('*').eq('organization_id', query.organizationId);
    if (query.status !== undefined) q = q.eq('status', query.status);
    if (cursor.value)
      q = q.or(
        `created_at.lt.${cursor.value.at},and(created_at.eq.${cursor.value.at},id.lt.${cursor.value.id})`,
      );
    const rows = await fetchMany(
      q
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.page.limit + 1),
      ReferralRowSchema,
    );
    if (!rows.ok) return rows;
    const items = rows.value
      .slice(0, query.page.limit)
      .map((r) => Referral.rehydrate(toReferralProps(r)));
    const last = items[items.length - 1];
    return ok({
      items,
      nextCursor:
        rows.value.length > query.page.limit && last
          ? cursorOf(last.snapshot().createdAt, last.id)
          : null,
    });
  }
}
