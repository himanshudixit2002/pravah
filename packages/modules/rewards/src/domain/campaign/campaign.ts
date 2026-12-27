import {
  CommonErrors,
  Money,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { RewardsErrors } from '../errors';
import { pendingEvent, type PendingEvent } from '../pending-event';
import { type RuleRegistries } from '../rules/registry';
import { type RuleSet } from '../rules/types';
import { type CampaignEndReason, type CampaignEvent, type CampaignId, type CampaignStatus } from '../types';
import { validateSettings, type CampaignSettings } from './settings';
import { EDITABLE_STATUSES, campaignStatusMachine } from './status';

export interface CampaignProps extends CampaignSettings {
  readonly id: CampaignId;
  readonly organizationId: OrganizationId;
  readonly currency: string;
  readonly status: CampaignStatus;
  /** Committed reward cost (issued voucher values not revoked, plus redeemed discounts). */
  readonly spent: Money;
  /** Awards granted (one per campaign and purchase), net of clawbacks. */
  readonly issuedCount: number;
  /** Bumped whenever the rules change, so traces name the exact rules they ran. */
  readonly rulesVersion: number;
  readonly version: number;
  readonly activatedAt: Date | null;
  readonly endedAt: Date | null;
  readonly endedReason: CampaignEndReason | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly updatedBy: UserId | null;
}

export interface NewCampaign {
  readonly id: CampaignId;
  readonly organizationId: OrganizationId;
  readonly currency: string;
  readonly settings: CampaignSettings;
  readonly now: Date;
  readonly actorId: UserId | null;
}

function invalid(issues: readonly { path: string; message: string }[]): DomainError {
  return RewardsErrors.CampaignInvalid({ issues });
}

/** A transition outcome: the next status plus the events the transition publishes. */
export interface CampaignTransition {
  readonly from: CampaignStatus;
  readonly to: CampaignStatus;
  readonly event: CampaignEvent;
  readonly events: readonly PendingEvent[];
}

/**
 * The campaign aggregate: settings, status machine, schedule and the counters `rewards_grant` keeps
 * (`spent`, `issuedCount`). Settings change only in draft or paused; rules are versioned.
 */
export class Campaign {
  private constructor(private props: CampaignProps) {}

  static create(input: NewCampaign, registries: RuleRegistries): Result<Campaign, DomainError> {
    const checked = validateSettings(input.settings, input.currency, registries);
    if (checked.issues.length > 0 || checked.rules === null) return err(invalid(checked.issues));
    return ok(
      new Campaign({
        ...input.settings,
        name: input.settings.name.trim(),
        rules: checked.rules,
        id: input.id,
        organizationId: input.organizationId,
        currency: input.currency,
        status: 'draft',
        spent: Money.zero(input.currency),
        issuedCount: 0,
        rulesVersion: 1,
        version: 1,
        activatedAt: null,
        endedAt: null,
        endedReason: null,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        updatedBy: input.actorId,
      }),
    );
  }

  static rehydrate(props: CampaignProps): Campaign {
    return new Campaign(props);
  }

  get id(): CampaignId {
    return this.props.id;
  }

  get status(): CampaignStatus {
    return this.props.status;
  }

  get rules(): RuleSet {
    return this.props.rules;
  }

  snapshot(): CampaignProps {
    return this.props;
  }

  isEditable(): boolean {
    return EDITABLE_STATUSES.includes(this.props.status);
  }

  /** Replaces the settings (draft or paused only); a rules change bumps `rulesVersion`. */
  update(
    settings: CampaignSettings,
    registries: RuleRegistries,
    now: Date,
    actorId: UserId | null,
  ): Result<void, DomainError> {
    if (!this.isEditable()) {
      return err(RewardsErrors.CampaignNotEditable({ status: this.props.status }));
    }
    const checked = validateSettings(settings, this.props.currency, registries);
    if (checked.issues.length > 0 || checked.rules === null) return err(invalid(checked.issues));
    const rulesChanged = JSON.stringify(checked.rules) !== JSON.stringify(this.props.rules);
    this.props = {
      ...this.props,
      ...settings,
      name: settings.name.trim(),
      rules: checked.rules,
      rulesVersion: this.props.rulesVersion + (rulesChanged ? 1 : 0),
      updatedAt: now,
      updatedBy: actorId,
    };
    return ok();
  }

  /** What blocks publishing: terms, at least one rule, an end date still ahead. */
  readiness(now: Date): Result<void, DomainError> {
    if ((this.props.terms ?? '').trim().length === 0) return err(RewardsErrors.CampaignTermsRequired());
    if (this.props.rules.rules.length === 0) return err(RewardsErrors.CampaignRulesRequired());
    const ends = this.props.schedule.endsAt;
    if (ends !== null && ends.getTime() <= now.getTime()) {
      return err(RewardsErrors.CampaignScheduleEnded({ endsAt: ends.toISOString() }));
    }
    return ok();
  }

  /** "Publish" means start now when the start has passed, otherwise wait as scheduled. */
  publishEvent(now: Date): CampaignEvent {
    return this.props.schedule.startsAt.getTime() > now.getTime() ? 'schedule' : 'activate';
  }

  /**
   * The automatic transition due at `now`, if any: start a scheduled campaign, end one whose window
   * closed, or end an active one whose budget or issuance cap is used up.
   */
  dueTransition(now: Date): { readonly event: CampaignEvent; readonly reason: CampaignEndReason | null } | null {
    const p = this.props;
    const ended = p.schedule.endsAt !== null && p.schedule.endsAt.getTime() <= now.getTime();
    if (p.status === 'scheduled') {
      if (ended) return { event: 'end', reason: 'schedule' };
      return p.schedule.startsAt.getTime() <= now.getTime() ? { event: 'activate', reason: null } : null;
    }
    if (p.status === 'active' || p.status === 'paused') {
      if (ended) return { event: 'end', reason: 'schedule' };
      if (p.status === 'active' && p.budget !== null && p.spent.greaterThanOrEqual(p.budget)) {
        return { event: 'end', reason: 'budget_exhausted' };
      }
      if (p.status === 'active' && p.issuanceCap !== null && p.issuedCount >= p.issuanceCap) {
        return { event: 'end', reason: 'issuance_cap' };
      }
    }
    return null;
  }

  /** Applies a status event; returns the transition with the events it publishes. */
  transition(
    event: CampaignEvent,
    now: Date,
    actorId: UserId | null,
    reason: CampaignEndReason = 'manual',
  ): Result<CampaignTransition, DomainError> {
    const from = this.props.status;
    const next = campaignStatusMachine.transition(from, event);
    if (!next.ok) return next;
    if ((event === 'activate' || event === 'schedule' || event === 'resume') && from !== 'paused') {
      const ready = this.readiness(now);
      if (!ready.ok) return ready;
    }
    if (event === 'resume') {
      const ends = this.props.schedule.endsAt;
      if (ends !== null && ends.getTime() <= now.getTime()) {
        return err(RewardsErrors.CampaignScheduleEnded({ endsAt: ends.toISOString() }));
      }
    }
    if (event === 'activate' && this.props.schedule.startsAt.getTime() > now.getTime() && from !== 'scheduled') {
      return err(CommonErrors.ValidationFailed({ reason: 'the start date is in the future: schedule it' }));
    }
    this.props = {
      ...this.props,
      status: next.value,
      activatedAt: next.value === 'active' ? now : this.props.activatedAt,
      endedAt: next.value === 'ended' ? now : this.props.endedAt,
      endedReason: next.value === 'ended' ? reason : this.props.endedReason,
      updatedAt: now,
      updatedBy: actorId,
    };
    return ok({ from, to: next.value, event, events: this.eventsFor(next.value, from, now) });
  }

  private eventsFor(to: CampaignStatus, from: CampaignStatus, now: Date): readonly PendingEvent[] {
    const p = this.props;
    if (to === 'active') {
      return [
        pendingEvent('CampaignActivated', {
          organizationId: p.organizationId,
          campaignId: p.id,
          name: p.name,
          templateKey: p.templateKey,
          startsAt: p.schedule.startsAt.toISOString(),
          endsAt: p.schedule.endsAt?.toISOString() ?? null,
        }),
      ];
    }
    if (to === 'paused') {
      return [pendingEvent('CampaignPaused', { organizationId: p.organizationId, campaignId: p.id })];
    }
    if (to === 'ended' && from !== 'ended') {
      return [
        pendingEvent('CampaignEnded', {
          organizationId: p.organizationId,
          campaignId: p.id,
          reason: p.endedReason ?? 'manual',
          endedAt: now.toISOString(),
        }),
      ];
    }
    return [];
  }

  /** Records a successful award (in-memory mirror of `rewards_grant`'s counter update). */
  recordAward(cost: Money, now: Date): void {
    this.props = {
      ...this.props,
      spent: this.props.spent.add(cost),
      issuedCount: this.props.issuedCount + 1,
      updatedAt: now,
    };
  }

  /** Releases an award's counters after a clawback (mirror of `rewards_revoke_for_source`). */
  releaseAward(cost: Money, now: Date): void {
    const spent = this.props.spent.subtract(cost);
    this.props = {
      ...this.props,
      spent: spent.isNegative() ? Money.zero(this.props.currency) : spent,
      issuedCount: Math.max(0, this.props.issuedCount - 1),
      updatedAt: now,
    };
  }

  /** Records a redeemed discount's cost (coupons count at redemption). */
  addSpend(cost: Money, now: Date): void {
    this.props = { ...this.props, spent: this.props.spent.add(cost), updatedAt: now };
  }

  /** Repositories bump the version on every write (the SQL trigger does the same). */
  withVersion(version: number): Campaign {
    return new Campaign({ ...this.props, version });
  }
}
