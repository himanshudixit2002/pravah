import { describe, expect, it } from 'vitest';
import { canTransition, transition } from './state-machine';
import { FILE_STATUSES } from './types';

describe('file state machine', () => {
  it('allows pending -> ready, pending/ready -> deleted and nothing else', () => {
    expect(transition('pending', 'finalize')).toEqual({ ok: true, value: 'ready' });
    expect(transition('pending', 'delete')).toEqual({ ok: true, value: 'deleted' });
    expect(transition('ready', 'delete')).toEqual({ ok: true, value: 'deleted' });
    for (const [from, event] of [
      ['ready', 'finalize'],
      ['deleted', 'finalize'],
      ['deleted', 'delete'],
    ] as const) {
      const result = transition(from, event);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
        expect(result.error.details).toEqual({ from, event });
      }
      expect(canTransition(from, event)).toBe(false);
    }
    expect(canTransition('pending', 'finalize')).toBe(true);
    expect(FILE_STATUSES).toEqual(['pending', 'ready', 'deleted']);
  });
});
