import { describe, expect, it } from 'vitest';
import { SeededRandomnessSource } from '@pravah/kernel';
import { generateConfettiParticles, particleFrame } from './confetti';

describe('confetti', () => {
  it('is deterministic for a seed', () => {
    const a = generateConfettiParticles(new SeededRandomnessSource(7), { count: 10 });
    const b = generateConfettiParticles(new SeededRandomnessSource(7), { count: 10 });
    expect(a).toEqual(b);
    expect(a).toHaveLength(10);
    for (const p of a) {
      expect(Math.abs(p.angle)).toBeLessThanOrEqual(70);
      expect(p.velocity).toBeGreaterThanOrEqual(520);
      expect(p.colorIndex).toBeLessThan(4);
    }
  });

  it('moves particles up then down and fades them out', () => {
    const [p] = generateConfettiParticles(new SeededRandomnessSource(3), { count: 1, spread: 0 });
    if (!p) throw new Error('expected a particle');
    const start = particleFrame({ ...p, delay: 0 }, 0.05, 1500);
    const end = particleFrame({ ...p, delay: 0 }, 1, 1500);
    expect(start.y).toBeLessThan(0);
    expect(end.y).toBeGreaterThan(start.y);
    expect(end.opacity).toBe(0);
    expect(particleFrame({ ...p, delay: 0.5 }, 0.2, 1500).opacity).toBe(0);
  });
});
