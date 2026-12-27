import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Page,
  type Result,
} from '@pravah/kernel';
import { z } from 'zod';
import { type InvoiceId } from '../../domain/ids';
import { LoyaltyAccount } from '../../domain/loyalty/account';
import { LEDGER_SOURCES, type PointsLedgerEntry } from '../../domain/loyalty/ledger';
import {
  BASE_MULTIPLIER_BP,
  type LoyaltyProgramProps,
  type VoidPolicy,
} from '../../domain/loyalty/program';
import {
  type EarnCommand,
  type LedgerQuery,
  type LedgerWrite,
  type LoyaltyAccountRepository,
  type LoyaltyProgramRepository,
  type RedeemCommand,
  type RevokeRewardCommand,
} from '../../domain/ports';
import { decodeCursorSeq, encodeCursorSeq } from './ledger-cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
  type SupabaseResponse,
} from './client';
import {
  AccountRowSchema,
  LedgerRowSchema,
  LedgerWriteSchema,
  LotRowSchema,
  ProgramRowSchema,
  programToJson,
  toAccountProps,
  toLedgerEntry,
  toProgramProps,
} from './rows';

export class SupabaseLoyaltyProgramRepository implements LoyaltyProgramRepository {
  constructor(private readonly session: SupabaseLike) {}

  async find(organizationId: OrganizationId): AsyncResult<LoyaltyProgramProps | null> {
    const row = await fetchOne(
      this.session.from(T.programs).select('*').eq('organization_id', organizationId).maybeSingle(),
      ProgramRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toProgramProps(row.value));
  }

  async save(
    program: LoyaltyProgramProps,
    expectedVersion: number,
  ): AsyncResult<LoyaltyProgramProps> {
    const row = await fetchOne(
      this.session.rpc(FN.configureLoyalty, {
        p_org: program.organizationId,
        p_program: programToJson(program),
        p_expected_version: expectedVersion,
      }),
      ProgramRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no program returned' }))
      : ok(toProgramProps(row.value));
  }
}

function toWrite(value: z.output<typeof LedgerWriteSchema>): LedgerWrite {
  return {
    entries: value.entries.map(toLedgerEntry),
    account: value.account ? LoyaltyAccount.rehydrate(toAccountProps(value.account)) : null,
    replayed: value.replayed,
  };
}

/**
 * Points units of work: earning, reversals, expiry and folds are worker-side (service client);
 * redemption and tier re-evaluation member- or customer-side (permission or ownership in SQL).
 */
export class SupabaseLoyaltyAccountRepository implements LoyaltyAccountRepository {
  constructor(
    private readonly session: SupabaseLike,
    private readonly service: SupabaseLike,
  ) {}

  private async write(query: PromiseLike<SupabaseResponse>): AsyncResult<LedgerWrite> {
    const value = await fetchOne(query, LedgerWriteSchema);
    if (!value.ok) return value;
    return value.value === null
      ? ok({ entries: [], account: null, replayed: true })
      : ok(toWrite(value.value));
  }

  private async entries(query: PromiseLike<SupabaseResponse>): AsyncResult<PointsLedgerEntry[]> {
    const rows = await fetchMany(query, LedgerRowSchema);
    if (!rows.ok) return rows;
    return ok(rows.value.map(toLedgerEntry));
  }

  async find(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<LoyaltyAccount | null> {
    const row = await fetchOne(
      this.session
        .from(T.accounts)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('customer_id', customerId)
        .maybeSingle(),
      AccountRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(null);
    const lots = await fetchMany(
      this.session
        .from(T.lots)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('customer_id', customerId),
      LotRowSchema,
    );
    if (!lots.ok) return lots;
    return ok(
      LoyaltyAccount.rehydrate(
        toAccountProps(
          row.value,
          lots.value.filter((l) => l.remaining > 0),
        ),
      ),
    );
  }

  earn(c: EarnCommand): AsyncResult<LedgerWrite> {
    return this.write(
      this.service.rpc(FN.earnPoints, {
        p_org: c.organizationId,
        p_customer: c.customerId,
        p_entry_id: c.entryId,
        p_points: c.points,
        p_source_type: c.sourceType,
        p_source_id: c.sourceId,
        p_source_invoice_id: c.sourceInvoiceId,
        p_campaign_id: c.campaignId,
        p_expires_at: c.expiresAt?.toISOString() ?? null,
        p_details: c.details,
        p_expected_multiplier_bp: c.expectedMultiplierBp ?? null,
      }),
    );
  }

  redeem(c: RedeemCommand): AsyncResult<LedgerWrite> {
    return this.write(
      this.session.rpc(FN.redeemPoints, {
        p_org: c.organizationId,
        p_customer: c.customerId,
        p_entry_id: c.entryId,
        p_points: c.points,
        p_invoice_id: c.invoiceId,
        p_reference: c.reference,
        p_idempotency_key: c.idempotencyKey,
      }),
    );
  }

  async reverseRewardCredit(c: RevokeRewardCommand): AsyncResult<LedgerWrite> {
    const row = await fetchOne(
      this.service.rpc(FN.reverseRewardPoints, {
        p_org: c.organizationId,
        p_customer: c.customerId,
        p_campaign_id: c.campaignId,
        p_invoice_id: c.sourceInvoiceId,
        p_points: c.points,
        p_policy: c.policy,
      }),
      LedgerRowSchema,
    );
    if (!row.ok) return row;
    return ok(
      row.value === null
        ? { entries: [], account: null, replayed: true }
        : { entries: [toLedgerEntry(row.value)], account: null, replayed: false },
    );
  }

  async reverseInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
    policy: VoidPolicy,
    _now: Date,
  ): AsyncResult<LedgerWrite[]> {
    const rows = await this.entries(
      this.service.rpc(FN.reverseInvoicePoints, {
        p_org: organizationId,
        p_invoice_id: invoiceId,
        p_policy: policy,
      }),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((e) => ({ entries: [e], account: null, replayed: false })));
  }

  async expireDue(now: Date, limit: number): AsyncResult<LedgerWrite[]> {
    const rows = await this.entries(
      this.service.rpc(FN.expirePoints, { p_now: now.toISOString(), p_limit: limit }),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((e) => ({ entries: [e], account: null, replayed: false })));
  }

  upgradeTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    tierKey: string,
    _now: Date,
  ): AsyncResult<LedgerWrite> {
    return this.write(
      this.service.rpc(FN.upgradeTier, {
        p_org: organizationId,
        p_customer: customerId,
        p_tier_key: tierKey,
      }),
    );
  }

  evaluateTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    _now: Date,
  ): AsyncResult<LedgerWrite> {
    return this.write(
      this.session.rpc(FN.evaluateTier, { p_org: organizationId, p_customer: customerId }),
    );
  }

  async invoiceEarnEntry(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PointsLedgerEntry | null> {
    const rows = await this.entries(
      this.service
        .from(T.ledger)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('kind', 'earn')
        .eq('source_type', LEDGER_SOURCES.invoice)
        .eq('source_id', invoiceId)
        .limit(1),
    );
    if (!rows.ok) return rows;
    return ok(rows.value[0] ?? null);
  }

  async addMultiplier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    invoiceId: InvoiceId,
    multiplierBp: number,
    grantRef: string,
  ): AsyncResult<{ readonly maxBp: number; readonly inserted: boolean }> {
    const value = await fetchOne(
      this.service.rpc(FN.addMultiplier, {
        p_org: organizationId,
        p_customer: customerId,
        p_invoice_id: invoiceId,
        p_multiplier_bp: multiplierBp,
        p_grant_ref: grantRef,
      }),
      z.object({ maxBp: z.number().int(), inserted: z.boolean() }),
    );
    if (!value.ok) return value;
    return value.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no multiplier returned' }))
      : ok(value.value);
  }

  async invoiceMultiplier(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<number | null> {
    const rows = await fetchMany(
      this.service
        .from(T.multipliers)
        .select('multiplier_bp')
        .eq('organization_id', organizationId)
        .eq('invoice_id', invoiceId),
      z.object({ multiplier_bp: z.number().int() }),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.length === 0 ? null : Math.max(...rows.value.map((r) => r.multiplier_bp)));
  }

  async appliedMultiplier(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<number> {
    const rows = await this.entries(
      this.service
        .from(T.ledger)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('kind', 'earn')
        .eq('source_invoice_id', invoiceId),
    );
    if (!rows.ok) return rows;
    const applied = rows.value
      .map((e) =>
        e.sourceType === LEDGER_SOURCES.invoice
          ? e.details.invoiceMultiplierBp
          : e.sourceType === LEDGER_SOURCES.invoiceMultiplier
            ? e.details.multiplierBp
            : null,
      )
      .filter((bp): bp is number => typeof bp === 'number');
    return ok(Math.max(BASE_MULTIPLIER_BP, ...applied));
  }

  async ledger(query: LedgerQuery): AsyncResult<Page<PointsLedgerEntry>> {
    const before: Result<number | null, DomainError> = decodeCursorSeq(query.page.cursor);
    if (!before.ok) return before;
    let q = this.session
      .from(T.ledger)
      .select('*')
      .eq('organization_id', query.organizationId)
      .eq('customer_id', query.customerId);
    if (before.value !== null) q = q.lt('seq', before.value);
    const rows = await fetchMany(
      q.order('seq', { ascending: false }).limit(query.page.limit + 1),
      LedgerRowSchema,
    );
    if (!rows.ok) return rows;
    const kept = rows.value.slice(0, query.page.limit);
    const last = kept[kept.length - 1];
    return ok({
      items: kept.map(toLedgerEntry),
      nextCursor: rows.value.length > query.page.limit && last ? encodeCursorSeq(last.seq) : null,
    });
  }
}
