import {
  asId,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
} from '@pravah/kernel';
import { applyCampaignChange, campaignChange, type CampaignChange } from '../../domain/campaigns';
import { applyClaimChange, claimCounter, type ClaimChange } from '../../domain/claims';
import { applyDrawChange, type DrawChange } from '../../domain/draws';
import { ReportingErrors } from '../../domain/errors';
import { type LocalDate } from '../../domain/local-date';
import { type ApplyOutcome, type GrowthProjectionStore } from '../../domain/ports';
import { earliest } from '../../domain/precedence';
import {
  key,
  type DrawParticipantRow,
  type InMemoryReportingDatabase,
  type ParticipantRow,
} from './database';

const AGGREGATE = {
  campaign: 'campaign',
  claim: 'claim',
  draw: 'draw',
  customer: 'customer',
} as const;

function foreign(organizationId: OrganizationId, id: string): DomainError {
  return ReportingErrors.EventInvalid({
    reason: 'record of another organization',
    organizationId,
    id,
  });
}

/** Mirrors `reporting_apply_campaign`, `_claim`, `_draw` and `_customer`. */
export class InMemoryGrowthProjectionStore implements GrowthProjectionStore {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  applyCampaign(eventId: string, change: CampaignChange): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.campaign)) return Promise.resolve(ok('duplicate'));
    const problem = this.campaignProblem(change);
    if (problem !== null) return Promise.resolve(err(problem));
    this.db.markApplied(eventId, AGGREGATE.campaign);
    this.commitCampaign(change);
    return Promise.resolve(ok('applied'));
  }

  applyClaim(eventId: string, change: ClaimChange): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.claim)) return Promise.resolve(ok('duplicate'));
    const existing = this.db.claims.get(change.claimId);
    if (existing !== undefined && existing.organizationId !== change.organizationId) {
      return Promise.resolve(err(foreign(change.organizationId, change.claimId)));
    }
    const counter =
      change.campaignId === null
        ? null
        : campaignChange(
            { organizationId: change.organizationId, campaignId: change.campaignId, at: change.at },
            { increments: { [claimCounter(change.kind)]: 1 } },
          );
    const problem = counter === null ? null : this.campaignProblem(counter);
    if (problem !== null) return Promise.resolve(err(problem));
    this.db.markApplied(eventId, AGGREGATE.claim);
    this.db.claims.set(change.claimId, applyClaimChange(existing ?? null, change));
    if (counter !== null) this.commitCampaign(counter);
    return Promise.resolve(ok('applied'));
  }

  applyDraw(eventId: string, change: DrawChange): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.draw)) return Promise.resolve(ok('duplicate'));
    const existing = this.db.draws.get(change.drawId);
    if (existing !== undefined && existing.organizationId !== change.organizationId) {
      return Promise.resolve(err(foreign(change.organizationId, change.drawId)));
    }
    this.db.markApplied(eventId, AGGREGATE.draw);
    let newParticipant = false;
    if (change.kind === 'entries') {
      const participants =
        this.db.drawParticipants.get(change.drawId) ?? new Map<string, DrawParticipantRow>();
      const current = participants.get(change.customerId);
      newParticipant = current === undefined;
      participants.set(change.customerId, {
        organizationId: change.organizationId,
        customerId: change.customerId,
        entries: (current?.entries ?? 0) + change.entries,
      });
      this.db.drawParticipants.set(change.drawId, participants);
    }
    this.db.draws.set(change.drawId, applyDrawChange(existing ?? null, change, newParticipant));
    return Promise.resolve(ok('applied'));
  }

  applyCustomer(
    eventId: string,
    organizationId: OrganizationId,
    customerId: string,
    createdAt: Date,
    createdDay: LocalDate,
  ): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.customer)) return Promise.resolve(ok('duplicate'));
    this.db.markApplied(eventId, AGGREGATE.customer);
    const k = key(organizationId, customerId);
    const current = this.db.customers.get(k);
    const keepCurrent = current !== undefined && current.createdAt.getTime() <= createdAt.getTime();
    if (!keepCurrent)
      this.db.customers.set(k, { organizationId, customerId, createdAt, createdDay });
    return Promise.resolve(ok('applied'));
  }

  private campaignProblem(change: CampaignChange): DomainError | null {
    const existing = this.db.campaigns.get(change.campaignId);
    if (existing === undefined) return null;
    if (existing.organizationId !== change.organizationId)
      return foreign(change.organizationId, change.campaignId);
    if (
      existing.currency !== null &&
      change.currency !== null &&
      existing.currency !== change.currency
    ) {
      return ReportingErrors.CurrencyMismatch({
        expected: existing.currency,
        actual: change.currency,
      });
    }
    return null;
  }

  private commitCampaign(change: CampaignChange): void {
    const existing = this.db.campaigns.get(change.campaignId) ?? null;
    this.db.campaigns.set(change.campaignId, applyCampaignChange(existing, change));
    if (change.participant !== null) {
      const participants =
        this.db.campaignParticipants.get(change.campaignId) ?? new Map<string, ParticipantRow>();
      const current = participants.get(change.participant);
      participants.set(change.participant, {
        organizationId: change.organizationId,
        customerId: asId<'CustomerId'>(change.participant),
        firstAt: earliest(current?.firstAt ?? null, change.at) ?? change.at,
      });
      this.db.campaignParticipants.set(change.campaignId, participants);
    }
    if (change.invoiceId !== null) {
      const invoices = this.db.campaignInvoices.get(change.campaignId) ?? new Set<string>();
      invoices.add(change.invoiceId);
      this.db.campaignInvoices.set(change.campaignId, invoices);
    }
  }
}
