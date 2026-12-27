import { DEFAULT_CODE_LENGTH } from '../domain/codes';
import { DEFAULT_HOLD_MINUTES } from '../domain/reservation';
import { DEFAULT_RISK_THRESHOLDS, type RiskThresholds } from '../domain/risk';
import { DEFAULT_VELOCITY_LIMITS, type VelocityLimits } from '../domain/velocity';

/** Tunable policy. Defaults suit an Indian small business; composition roots may override. */
export interface RewardsConfig {
  readonly currency: string;
  /** Timezone used for claimed invoice dates when nothing better is known. */
  readonly defaultTimezone: string;
  readonly holdMinutes: number;
  /** `SendExpiryReminders` announces vouchers expiring within this many days. */
  readonly reminderDays: number;
  readonly velocityLimits: VelocityLimits;
  readonly riskThresholds: RiskThresholds;
  readonly codeLength: number;
  /** Bulk jobs mint at most this many chunks per run, so one run stays short. */
  readonly jobChunksPerRun: number;
  readonly maxSimulationPurchases: number;
  /** Claims for purchases older than this are refused. */
  readonly maxClaimAgeDays: number;
  /** Code validations per device or IP per hour before `VALIDATION_RATE_LIMITED`. */
  readonly validationsPerHour: number;
  readonly scheduleTickBatch: number;
}

export const DEFAULT_REWARDS_CONFIG: RewardsConfig = {
  currency: 'INR',
  defaultTimezone: 'Asia/Kolkata',
  holdMinutes: DEFAULT_HOLD_MINUTES,
  reminderDays: 3,
  velocityLimits: DEFAULT_VELOCITY_LIMITS,
  riskThresholds: DEFAULT_RISK_THRESHOLDS,
  codeLength: DEFAULT_CODE_LENGTH,
  jobChunksPerRun: 10,
  maxSimulationPurchases: 20_000,
  maxClaimAgeDays: 365,
  validationsPerHour: 120,
  scheduleTickBatch: 200,
};
