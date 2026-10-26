import {
  type Money,
  err,
  ok,
  type BranchId,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type IsoDate } from './dates';
import { AccountingErrors } from './errors';
import { type FileId, type JournalId, type PeriodId } from './ids';
import {
  mirrorLine,
  sumCredits,
  sumDebits,
  validateJournalLines,
  type JournalLine,
  type JournalLineInput,
} from './journal-line';
import { transitionJournal, type JournalStatus } from './journal-status';

/** `sourceType` values the module itself produces; event handlers use the event's document type. */
export const JOURNAL_SOURCE_TYPES = {
  manual: 'manual',
  recurring: 'recurring',
  reversal: 'reversal',
  transfer: 'transfer',
  openingBalance: 'opening_balance',
  closing: 'fiscal_year_close',
  depreciation: 'depreciation',
  statement: 'bank_statement',
} as const;

export interface JournalProps {
  readonly id: JournalId;
  readonly organizationId: OrganizationId;
  /** `JV/<fiscal year>/<0001>`, assigned when posted. */
  readonly number: string | null;
  readonly journalDate: IsoDate;
  readonly periodId: PeriodId | null;
  readonly status: JournalStatus;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly narration: string;
  readonly branchId: BranchId | null;
  readonly currency: string;
  readonly lines: readonly JournalLine[];
  readonly postedAt: Date | null;
  readonly postedBy: UserId | null;
  readonly reversedByJournalId: JournalId | null;
  readonly reversesJournalId: JournalId | null;
  readonly attachmentFileIds: readonly FileId[];
  readonly createdBy: UserId | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewJournalInput {
  readonly id: JournalId;
  readonly organizationId: OrganizationId;
  readonly journalDate: IsoDate;
  readonly narration: string;
  readonly lines: readonly JournalLineInput[];
  readonly currency?: string;
  readonly sourceType?: string | null;
  readonly sourceId?: string | null;
  readonly branchId?: BranchId | null;
  readonly attachmentFileIds?: readonly FileId[];
  readonly createdBy?: UserId | null;
  readonly createdAt: Date;
}

/**
 * The journal aggregate: a dated, narrated, balanced set of lines. Lifecycle is `draft` ->
 * (`pending_approval` ->) `posted` -> `reversed`; a posted journal is immutable and corrected only by a
 * mirror-image reversal journal that references it.
 */
export class Journal {
  private constructor(private props: JournalProps) {}

  /** Validates lines and narration and returns a draft. */
  static create(input: NewJournalInput): Result<Journal> {
    const currency = (input.currency ?? 'INR').toUpperCase();
    const lines = validateJournalLines(input.lines, currency);
    if (!lines.ok) return lines;
    const narration = input.narration.trim();
    if (narration.length === 0 || narration.length > 500) {
      return err(AccountingErrors.JournalLineInvalid({ field: 'narration' }));
    }
    return ok(
      new Journal({
        id: input.id,
        organizationId: input.organizationId,
        number: null,
        journalDate: input.journalDate,
        periodId: null,
        status: 'draft',
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        narration,
        branchId: input.branchId ?? null,
        currency,
        lines: lines.value,
        postedAt: null,
        postedBy: null,
        reversedByJournalId: null,
        reversesJournalId: null,
        attachmentFileIds: input.attachmentFileIds ?? [],
        createdBy: input.createdBy ?? null,
        version: 1,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      }),
    );
  }

  static rehydrate(props: JournalProps): Journal {
    return new Journal(props);
  }

  snapshot(): JournalProps {
    return this.props;
  }

  get id(): JournalId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get status(): JournalStatus {
    return this.props.status;
  }

  get number(): string | null {
    return this.props.number;
  }

  get journalDate(): IsoDate {
    return this.props.journalDate;
  }

  get lines(): readonly JournalLine[] {
    return this.props.lines;
  }

  get version(): number {
    return this.props.version;
  }

  get sourceType(): string | null {
    return this.props.sourceType;
  }

  get sourceId(): string | null {
    return this.props.sourceId;
  }

  get currency(): string {
    return this.props.currency;
  }

  totalDebit(): Money {
    return sumDebits(this.props.lines, this.props.currency);
  }

  totalCredit(): Money {
    return sumCredits(this.props.lines, this.props.currency);
  }

  isPosted(): boolean {
    return this.props.status === 'posted' || this.props.status === 'reversed';
  }

  submitForApproval(at: Date): Result<void> {
    return this.move('submit', at);
  }

  reject(at: Date): Result<void> {
    return this.move('reject', at);
  }

  /** Posting assigns the number, the period and the audit trail; draft and pending journals may post. */
  post(input: {
    readonly number: string;
    readonly periodId: PeriodId;
    readonly at: Date;
    readonly by: UserId | null;
  }): Result<void> {
    const moved = transitionJournal(
      this.props.status,
      this.props.status === 'pending_approval' ? 'approve' : 'post',
    );
    if (!moved.ok) return moved;
    this.props = {
      ...this.props,
      status: moved.value,
      number: input.number,
      periodId: input.periodId,
      postedAt: input.at,
      postedBy: input.by,
      updatedAt: input.at,
      version: this.props.version + 1,
    };
    return ok();
  }

  /**
   * Builds the mirror journal that cancels this one (`reverse()` in the brief). Only posted journals
   * reverse, and only once; the original is marked `reversed` through `markReversed` when the
   * mirror posts.
   */
  reverse(input: {
    readonly id: JournalId;
    readonly journalDate: IsoDate;
    readonly reason: string;
    readonly createdBy: UserId | null;
    readonly createdAt: Date;
  }): Result<Journal> {
    if (this.props.status === 'reversed' || this.props.reversedByJournalId !== null) {
      return err(AccountingErrors.JournalAlreadyReversed({ journalId: this.props.id }));
    }
    if (this.props.status !== 'posted') {
      return err(
        AccountingErrors.JournalImmutable({ journalId: this.props.id, status: this.props.status }),
      );
    }
    const label = this.props.number ?? this.props.id;
    return ok(
      new Journal({
        ...this.props,
        id: input.id,
        number: null,
        journalDate: input.journalDate,
        periodId: null,
        status: 'draft',
        sourceType: JOURNAL_SOURCE_TYPES.reversal,
        sourceId: this.props.id,
        narration: `Reversal of ${label}: ${input.reason.trim()}`.slice(0, 500),
        lines: this.props.lines.map(mirrorLine),
        postedAt: null,
        postedBy: null,
        reversedByJournalId: null,
        reversesJournalId: this.props.id,
        attachmentFileIds: [],
        createdBy: input.createdBy,
        version: 1,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      }),
    );
  }

  markReversed(byJournalId: JournalId, at: Date): Result<void> {
    const moved = transitionJournal(this.props.status, 'reverse');
    if (!moved.ok) return moved;
    this.props = {
      ...this.props,
      status: moved.value,
      reversedByJournalId: byJournalId,
      updatedAt: at,
      version: this.props.version + 1,
    };
    return ok();
  }

  private move(event: 'submit' | 'reject', at: Date): Result<void> {
    const moved = transitionJournal(this.props.status, event);
    if (!moved.ok) return moved;
    this.props = {
      ...this.props,
      status: moved.value,
      updatedAt: at,
      version: this.props.version + 1,
    };
    return ok();
  }
}
