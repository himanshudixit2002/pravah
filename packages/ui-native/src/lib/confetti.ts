import type { RandomnessSource } from '@pravah/kernel';

export interface ConfettiParticle {
  readonly id: number;
  /** Launch direction in degrees, 0 = straight up, positive = clockwise. */
  readonly angle: number;
  /** Launch speed in px per second. */
  readonly velocity: number;
  readonly size: number;
  /** Index into the caller's colour list. */
  readonly colorIndex: number;
  /** Total spin over the burst, degrees. */
  readonly spin: number;
  /** Horizontal sway amplitude, px. */
  readonly drift: number;
  /** Start delay as a fraction of the burst duration. */
  readonly delay: number;
  /** 0 = square, 1 = strip. */
  readonly shape: 0 | 1;
}

export interface ConfettiOptions {
  readonly count?: number;
  readonly colorCount?: number;
  /** Half-width of the launch cone, degrees. Default 70. */
  readonly spread?: number;
  readonly minVelocity?: number;
  readonly maxVelocity?: number;
}

/** Deterministic particle set: the same seed draws the same burst, which keeps tests and snapshots stable. */
export function generateConfettiParticles(
  random: RandomnessSource,
  options: ConfettiOptions = {},
): ConfettiParticle[] {
  const { count = 28, colorCount = 4, spread = 70, minVelocity = 520, maxVelocity = 980 } = options;
  const unit = () => random.int(10_000) / 10_000;
  const particles: ConfettiParticle[] = [];
  for (let id = 0; id < count; id += 1) {
    particles.push({
      id,
      angle: (unit() * 2 - 1) * spread,
      velocity: minVelocity + unit() * (maxVelocity - minVelocity),
      size: 6 + Math.round(unit() * 6),
      colorIndex: random.int(Math.max(1, colorCount)),
      spin: (unit() * 2 - 1) * 720,
      drift: (unit() * 2 - 1) * 40,
      delay: unit() * 0.15,
      shape: random.int(2) === 0 ? 0 : 1,
    });
  }
  return particles;
}

export interface ParticleFrame {
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly opacity: number;
  readonly scale: number;
}

/**
 * Position of a particle at progress `t` in [0, 1] over `durationMs`. Pure ballistic motion with a
 * little horizontal sway; worklet-safe so it runs on the UI thread.
 */
export function particleFrame(
  p: ConfettiParticle,
  t: number,
  durationMs: number,
  gravity = 1400,
): ParticleFrame {
  'worklet';
  const local = (t - p.delay) / (1 - p.delay);
  if (local <= 0) return { x: 0, y: 0, rotate: 0, opacity: 0, scale: 0.4 };
  const seconds = (local * durationMs) / 1000;
  const rad = (p.angle * Math.PI) / 180;
  const vx = Math.sin(rad) * p.velocity;
  const vy = -Math.cos(rad) * p.velocity;
  const x = vx * seconds + Math.sin(local * Math.PI * 3) * p.drift * local;
  const y = vy * seconds + 0.5 * gravity * seconds * seconds;
  const fadeStart = 0.7;
  const opacity = local < fadeStart ? 1 : Math.max(0, 1 - (local - fadeStart) / (1 - fadeStart));
  const scale = local < 0.1 ? 0.4 + (local / 0.1) * 0.6 : 1;
  return { x, y, rotate: p.spin * local, opacity, scale };
}
