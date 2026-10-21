import { type Clock } from './clock';
import { CommonErrors, type DomainError } from './domain-error';
import { err, ok, type Result } from './result';

/** A half-open interval [start, end): `end` is excluded so adjacent ranges never overlap. */
export class DateRange {
  private constructor(
    readonly start: Date,
    readonly end: Date,
  ) {}

  static create(start: Date | string, end: Date | string): Result<DateRange, DomainError> {
    const s = new Date(start);
    const e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
      return err(CommonErrors.ValidationFailed({ field: 'dateRange', reason: 'invalid date' }));
    }
    if (e.getTime() < s.getTime()) {
      return err(CommonErrors.ValidationFailed({ field: 'dateRange', reason: 'end before start' }));
    }
    return ok(new DateRange(s, e));
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(start: Date | string, end: Date | string): DateRange {
    const r = DateRange.create(start, end);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  /** The last `days` days ending now (exclusive of the current instant). */
  static lastDays(days: number, clock: Clock): DateRange {
    const end = clock.now();
    return new DateRange(new Date(end.getTime() - days * 86_400_000), end);
  }

  get durationMs(): number {
    return this.end.getTime() - this.start.getTime();
  }

  contains(instant: Date): boolean {
    const t = instant.getTime();
    return t >= this.start.getTime() && t < this.end.getTime();
  }

  overlaps(other: DateRange): boolean {
    return this.start.getTime() < other.end.getTime() && other.start.getTime() < this.end.getTime();
  }

  equals(other: DateRange): boolean {
    return (
      this.start.getTime() === other.start.getTime() && this.end.getTime() === other.end.getTime()
    );
  }

  toJSON(): { start: string; end: string } {
    return { start: this.start.toISOString(), end: this.end.toISOString() };
  }
}
