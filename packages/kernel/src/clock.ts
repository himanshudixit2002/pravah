/** Port: the only way domain and application code learns the current time. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/** Deterministic clock for tests and simulations. */
export class FixedClock implements Clock {
  private current: Date;

  constructor(initial: Date | string = '2026-01-01T00:00:00.000Z') {
    this.current = new Date(initial);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(next: Date | string): void {
    this.current = new Date(next);
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }

  advanceDays(days: number): void {
    this.advance(days * 86_400_000);
  }
}

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
