import {
  CommonErrors,
  DEFAULT_TIMEZONE,
  type DomainError,
  err,
  ok,
  type Result,
} from '@pravah/kernel';

const PERIOD_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** A GST return period: one calendar month, written 'YYYY-MM'. */
export class TaxPeriod {
  private constructor(
    readonly year: number,
    readonly month: number,
  ) {}

  static create(raw: string): Result<TaxPeriod, DomainError> {
    const match = PERIOD_PATTERN.exec(raw.trim());
    if (!match) {
      return err(CommonErrors.ValidationFailed({ field: 'period', reason: 'expected YYYY-MM' }));
    }
    return ok(new TaxPeriod(Number(match[1]), Number(match[2])));
  }

  static of(year: number, month: number): TaxPeriod {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new RangeError(`Invalid period ${year}-${month}`);
    }
    return new TaxPeriod(year, month);
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(raw: string): TaxPeriod {
    const r = TaxPeriod.create(raw);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  /**
   * The period an instant falls in for a business in `timeZone`. A sale at 23:30 IST on 30 April belongs
   * to April even though it is already May in UTC.
   */
  static fromInstant(instant: Date, timeZone: string = DEFAULT_TIMEZONE): TaxPeriod {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(instant);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    return new TaxPeriod(year, month);
  }

  static fromIso(iso: string, timeZone: string = DEFAULT_TIMEZONE): TaxPeriod {
    return TaxPeriod.fromInstant(new Date(iso), timeZone);
  }

  next(): TaxPeriod {
    return this.month === 12
      ? new TaxPeriod(this.year + 1, 1)
      : new TaxPeriod(this.year, this.month + 1);
  }

  previous(): TaxPeriod {
    return this.month === 1
      ? new TaxPeriod(this.year - 1, 12)
      : new TaxPeriod(this.year, this.month - 1);
  }

  /** Indian fiscal year label, e.g. '2026-27' for any month from April 2026 to March 2027. */
  fiscalYear(startMonth = 4): string {
    const startYear = this.month >= startMonth ? this.year : this.year - 1;
    return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  }

  /** 'MMYYYY', the GSTN filing-period code. */
  toGstnCode(): string {
    return `${String(this.month).padStart(2, '0')}${this.year}`;
  }

  compare(other: TaxPeriod): -1 | 0 | 1 {
    const a = this.year * 12 + this.month;
    const b = other.year * 12 + other.month;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  equals(other: TaxPeriod): boolean {
    return this.compare(other) === 0;
  }

  toJSON(): string {
    return this.toString();
  }

  toString(): string {
    return `${this.year}-${String(this.month).padStart(2, '0')}`;
  }
}
