import { describe, expect, it } from 'vitest';
import { canTransition, eventForStatus, transition } from './state-machine';

describe('product state machine', () => {
  it('allows the documented transitions only', () => {
    expect(transition('draft', 'activate')).toEqual({ ok: true, value: 'active' });
    expect(transition('active', 'deactivate')).toEqual({ ok: true, value: 'draft' });
    expect(transition('draft', 'archive')).toEqual({ ok: true, value: 'archived' });
    expect(transition('active', 'archive')).toEqual({ ok: true, value: 'archived' });
    expect(transition('archived', 'restore')).toEqual({ ok: true, value: 'draft' });
    expect(canTransition('archived', 'activate')).toBe(false);
    expect(canTransition('draft', 'restore')).toBe(false);
    const invalid = transition('archived', 'archive');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('derives the event that reaches a target status', () => {
    expect(eventForStatus('draft', 'draft')).toBeNull();
    expect(eventForStatus('draft', 'active')).toBe('activate');
    expect(eventForStatus('active', 'draft')).toBe('deactivate');
    expect(eventForStatus('archived', 'draft')).toBe('restore');
    expect(eventForStatus('archived', 'active')).toBe('activate');
  });
});
