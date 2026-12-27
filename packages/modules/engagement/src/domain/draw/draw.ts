import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type CampaignId, type DrawEntryId, type DrawId, type FileId, type WinnerId } from '../ids';
import { EventCollector, isoString, pendingEvent, type PendingEvent } from '../pending-event';
import { optionalText, requiredText } from '../validation';
import { DEFAULT_COMPLIANCE, validateCompliance, type DrawCompliance } from './compliance';
import {
  drawStatusMachine,
  type DrawEvent,
  type DrawMode,
  type DrawStatus,
  type EntropySource,
} from './draw-status';
import { DRAW_ALGORITHM_VERSION, ENTROPY_MAX_LENGTH, isHashHex } from './fairness';
import { type DrawTierSpec } from './run-draw';
import { validateTiers, type DrawTier } from './tiers';

export const DRAW_NAME_MAX = 120;
export const DRAW_DESCRIPTION_MAX = 2000;
export const DEFAULT_DRAW_TIMEZONE = 'Asia/Kolkata';

export interface DrawEntropy {
  readonly source: EntropySource;
  readonly value: string;
}

/** One ranked position stored when a draw completes (`draw_results`). */
export interface DrawResultRow {
  readonly rank: number;
  readonly entryId: DrawEntryId;
  readonly customerId: CustomerId;
  readonly tierNo: number;
  readonly isAlternate: boolean;
  /** Winners get a `winners` row with this id; alternates keep it reserved until promoted. */
  readonly winnerId: WinnerId;
}

export interface DrawProps {
  readonly id: DrawId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly name: string;
  readonly description: string | null;
  readonly status: DrawStatus;
  readonly mode: DrawMode;
  readonly scheduledAt: Date;
  readonly entriesCloseAt: Date;
  readonly timezone: string;
  readonly entropy: DrawEntropy;
  readonly onePrizePerCustomer: boolean;
  readonly compliance: DrawCompliance;
  readonly tiers: readonly DrawTier[];
  readonly seedCommitmentHash: string | null;
  readonly committedEntryListHash: string | null;
  readonly committedEntryCount: number | null;
  readonly algorithmVersion: string;
  readonly committedAt: Date | null;
  readonly startedAt: Date | null;
  readonly completedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string | null;
  readonly proofFileId: FileId | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DrawSettings {
  readonly name: string;
  readonly description?: string | null | undefined;
  readonly mode: DrawMode;
  readonly scheduledAt: Date;
  /** Defaults to `scheduledAt`. */
  readonly entriesCloseAt?: Date | undefined;
  readonly timezone?: string | undefined;
  /** A published string the organiser sets; defaults to the ISO date of the draw (ADR-0110). */
  readonly entropyValue?: string | null | undefined;
  readonly onePrizePerCustomer?: boolean | undefined;
  readonly compliance?: DrawCompliance | undefined;
  readonly tiers: readonly DrawTier[];
}

export interface NewDraw extends DrawSettings {
  readonly id: DrawId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly now: Date;
}

/** `YYYY-MM-DD` of an instant in a time zone (the default entropy announced for a draw). */
export function isoDateIn(at: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(at);
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export const verificationPathOf = (drawId: string): string => `/draws/${drawId}/verify`;

interface ValidSettings {
  readonly name: string;
  readonly description: string | null;
  readonly mode: DrawMode;
  readonly scheduledAt: Date;
  readonly entriesCloseAt: Date;
  readonly timezone: string;
  readonly entropy: DrawEntropy;
  readonly onePrizePerCustomer: boolean;
  readonly compliance: DrawCompliance;
  readonly tiers: readonly DrawTier[];
}

function validateSettings(s: DrawSettings, now: Date): Result<ValidSettings, DomainError> {
  const name = requiredText('name', s.name, DRAW_NAME_MAX);
  if (!name.ok) return name;
  const description = optionalText('description', s.description, DRAW_DESCRIPTION_MAX);
  if (!description.ok) return description;
  const tiers = validateTiers(s.tiers);
  if (!tiers.ok) return tiers;
  const compliance = validateCompliance(s.compliance ?? DEFAULT_COMPLIANCE);
  if (!compliance.ok) return compliance;
  const entriesCloseAt = s.entriesCloseAt ?? s.scheduledAt;
  if (
    entriesCloseAt.getTime() > s.scheduledAt.getTime() ||
    s.scheduledAt.getTime() <= now.getTime()
  ) {
    return err(EngagementErrors.DrawScheduleInvalid());
  }
  const timezone = s.timezone ?? DEFAULT_DRAW_TIMEZONE;
  const announced = s.entropyValue?.trim() ?? '';
  if (announced.length > ENTROPY_MAX_LENGTH) {
    return err(EngagementErrors.DrawScheduleInvalid({ reason: 'entropy value too long' }));
  }
  const entropy: DrawEntropy =
    announced.length > 0
      ? { source: 'announced', value: announced }
      : { source: 'draw_date', value: isoDateIn(s.scheduledAt, timezone) };
  return ok({
    name: name.value,
    description: description.value,
    mode: s.mode,
    scheduledAt: s.scheduledAt,
    entriesCloseAt,
    timezone,
    entropy,
    onePrizePerCustomer: s.onePrizePerCustomer ?? true,
    compliance: compliance.value,
    tiers: tiers.value,
  });
}

/** A lucky draw: configuration, the commit-reveal lifecycle and the events it emits. */
export class Draw {
  private readonly events = new EventCollector();

  private constructor(private props: DrawProps) {}

  static create(input: NewDraw): Result<Draw, DomainError> {
    const settings = validateSettings(input, input.now);
    if (!settings.ok) return settings;
    return ok(
      new Draw({
        id: input.id,
        organizationId: input.organizationId,
        campaignId: input.campaignId,
        ...settings.value,
        status: 'draft',
        seedCommitmentHash: null,
        committedEntryListHash: null,
        committedEntryCount: null,
        algorithmVersion: DRAW_ALGORITHM_VERSION,
        committedAt: null,
        startedAt: null,
        completedAt: null,
        cancelledAt: null,
        cancelReason: null,
        proofFileId: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      }),
    );
  }

  static rehydrate(props: DrawProps): Draw {
    return new Draw(props);
  }

  get id(): DrawId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get campaignId(): CampaignId {
    return this.props.campaignId;
  }

  get status(): DrawStatus {
    return this.props.status;
  }

  get mode(): DrawMode {
    return this.props.mode;
  }

  get version(): number {
    return this.props.version;
  }

  get tiers(): readonly DrawTier[] {
    return this.props.tiers;
  }

  get entropy(): DrawEntropy {
    return this.props.entropy;
  }

  get compliance(): DrawCompliance {
    return this.props.compliance;
  }

  get onePrizePerCustomer(): boolean {
    return this.props.onePrizePerCustomer;
  }

  get seedCommitmentHash(): string | null {
    return this.props.seedCommitmentHash;
  }

  get committedEntryListHash(): string | null {
    return this.props.committedEntryListHash;
  }

  tierSpecs(): DrawTierSpec[] {
    return this.props.tiers.map((t) => ({
      tierNo: t.tierNo,
      winnerCount: t.winnerCount,
      alternateCount: t.alternateCount,
    }));
  }

  /** Entries attach while the draw is being prepared or is open, and only before entries close. */
  acceptsEntries(now: Date): boolean {
    return (
      (this.props.status === 'draft' || this.props.status === 'scheduled') &&
      now.getTime() < this.props.entriesCloseAt.getTime()
    );
  }

  /** A scheduled draw runs at its announced time; a manual one any time after commit. */
  isDue(now: Date): boolean {
    return this.props.mode === 'manual' || now.getTime() >= this.props.scheduledAt.getTime();
  }

  entriesClosed(now: Date): boolean {
    return now.getTime() >= this.props.entriesCloseAt.getTime();
  }

  update(patch: Partial<DrawSettings>, now: Date): Result<void, DomainError> {
    if (this.props.status !== 'draft')
      return err(EngagementErrors.DrawNotEditable({ status: this.status }));
    const p = this.props;
    const keepAnnounced = p.entropy.source === 'announced' ? p.entropy.value : null;
    const settings = validateSettings(
      {
        name: patch.name ?? p.name,
        description: patch.description === undefined ? p.description : patch.description,
        mode: patch.mode ?? p.mode,
        scheduledAt: patch.scheduledAt ?? p.scheduledAt,
        entriesCloseAt:
          patch.entriesCloseAt ?? (patch.scheduledAt === undefined ? p.entriesCloseAt : undefined),
        timezone: patch.timezone ?? p.timezone,
        entropyValue: patch.entropyValue === undefined ? keepAnnounced : patch.entropyValue,
        onePrizePerCustomer: patch.onePrizePerCustomer ?? p.onePrizePerCustomer,
        compliance: patch.compliance ?? p.compliance,
        tiers: patch.tiers ?? p.tiers,
      },
      now,
    );
    if (!settings.ok) return settings;
    this.props = { ...p, ...settings.value, updatedAt: now };
    return ok();
  }

  private move(event: DrawEvent, now: Date): Result<void, DomainError> {
    const next = drawStatusMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, updatedAt: now };
    return ok();
  }

  /**
   * Publishes the draw with its seed commitment. The application generated the seed and stored it in
   * the secret vault first; only `sha256(seed)` reaches the aggregate.
   */
  schedule(seedCommitmentHash: string, now: Date): Result<void, DomainError> {
    if (!isHashHex(seedCommitmentHash)) return err(EngagementErrors.DrawSeedMismatch());
    if (this.props.compliance.terms.length === 0) {
      return err(
        EngagementErrors.DrawScheduleInvalid({ reason: 'terms and conditions are required' }),
      );
    }
    if (this.props.entriesCloseAt.getTime() <= now.getTime()) {
      return err(EngagementErrors.DrawScheduleInvalid({ reason: 'entries already closed' }));
    }
    const moved = this.move('schedule', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, seedCommitmentHash };
    return ok();
  }

  /** Closes entries and publishes the entry list hash; emits `DrawScheduled` with both commitments. */
  commit(entryListHash: string, entryCount: number, now: Date): Result<void, DomainError> {
    if (entryCount < 1) return err(EngagementErrors.DrawNoEntries({ drawId: this.id }));
    if (!isHashHex(entryListHash)) return err(EngagementErrors.DrawEntryListMismatch());
    const moved = this.move('commit', now);
    if (!moved.ok) return moved;
    const seedCommitmentHash = this.props.seedCommitmentHash ?? '';
    this.props = {
      ...this.props,
      committedEntryListHash: entryListHash,
      committedEntryCount: entryCount,
      committedAt: now,
      // Committing early closes entries at that moment.
      entriesCloseAt:
        now.getTime() < this.props.entriesCloseAt.getTime() ? now : this.props.entriesCloseAt,
    };
    this.events.record(
      pendingEvent('DrawScheduled', {
        organizationId: this.organizationId,
        drawId: this.id,
        campaignId: this.campaignId,
        scheduledAt: isoString(this.props.scheduledAt),
        seedCommitmentHash,
        entryListHash,
      }),
    );
    return ok();
  }

  /** Freezes participants and exclusions; refuses a scheduled draw before its announced time. */
  start(now: Date): Result<void, DomainError> {
    if (this.props.status === 'committed' && !this.isDue(now)) {
      return err(EngagementErrors.DrawNotDue({ scheduledAt: isoString(this.props.scheduledAt) }));
    }
    const moved = this.move('start', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, startedAt: now };
    return ok();
  }

  /** Records completion and emits `DrawCompleted` with every ranked position. */
  complete(
    results: readonly DrawResultRow[],
    entryCount: number,
    now: Date,
  ): Result<void, DomainError> {
    const winners = [];
    for (const r of results) {
      const tier = this.props.tiers.find((t) => t.tierNo === r.tierNo);
      if (!tier)
        return err(EngagementErrors.DrawResultsInvalid({ reason: `unknown tier ${r.tierNo}` }));
      winners.push({
        winnerId: r.winnerId,
        entryId: r.entryId,
        customerId: r.customerId,
        prizeTierId: tier.id,
        prizeId: tier.prizeId,
        rank: r.rank,
        isAlternate: r.isAlternate,
      });
    }
    const moved = this.move('complete', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, completedAt: now };
    this.events.record(
      pendingEvent('DrawCompleted', {
        organizationId: this.organizationId,
        drawId: this.id,
        campaignId: this.campaignId,
        completedAt: isoString(now),
        entryCount,
        winners,
        verificationPath: verificationPathOf(this.id),
      }),
    );
    return ok();
  }

  cancel(reason: string, now: Date): Result<void, DomainError> {
    const text = requiredText('reason', reason, 500);
    if (!text.ok) return text;
    const moved = this.move('cancel', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, cancelledAt: now, cancelReason: text.value };
    this.events.record(
      pendingEvent('DrawCancelled', {
        organizationId: this.organizationId,
        drawId: this.id,
        campaignId: this.campaignId,
        reason: text.value,
        cancelledAt: isoString(now),
      }),
    );
    return ok();
  }

  attachProofFile(fileId: FileId): void {
    this.props = { ...this.props, proofFileId: fileId };
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  snapshot(): DrawProps {
    return { ...this.props, tiers: [...this.props.tiers] };
  }
}
