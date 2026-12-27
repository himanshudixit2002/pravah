import { describe, expect, it } from 'vitest';
import {
  MODERATION_ACTIONS,
  moderationEvent,
  moderationTarget,
  reviewStatusMachine,
} from './review-status';
import { REVIEW_STATUSES } from './types';

describe('review status machine', () => {
  it('declares every status and only removed is terminal', () => {
    expect([...reviewStatusMachine.states].sort()).toEqual([...REVIEW_STATUSES].sort());
    expect(REVIEW_STATUSES.filter((s) => reviewStatusMachine.isTerminal(s))).toEqual(['removed']);
  });

  it.each([
    ['visible', 'hide', 'hidden'],
    ['visible', 'remove', 'removed'],
    ['hidden', 'restore', 'visible'],
    ['hidden', 'remove', 'removed'],
  ] as const)('%s --%s--> %s', (from, event, to) => {
    expect(reviewStatusMachine.transition(from, event)).toEqual({ ok: true, value: to });
  });

  it.each([
    ['visible', 'restore'],
    ['hidden', 'hide'],
    ['removed', 'restore'],
    ['removed', 'hide'],
    ['removed', 'remove'],
  ] as const)('refuses %s --%s', (from, event) => {
    const result = reviewStatusMachine.transition(from, event);
    expect(!result.ok && result.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(reviewStatusMachine.canTransition(from, event)).toBe(false);
  });
});

describe('moderation mapping', () => {
  it('maps every action onto a status', () => {
    expect(MODERATION_ACTIONS.map(moderationTarget)).toEqual(['visible', 'hidden', 'removed']);
  });

  it.each([
    ['visible', 'approved', null],
    ['visible', 'hidden', 'hide'],
    ['visible', 'removed', 'remove'],
    ['hidden', 'approved', 'restore'],
    ['hidden', 'hidden', null],
    ['hidden', 'removed', 'remove'],
    ['removed', 'approved', null],
    ['removed', 'hidden', null],
    ['removed', 'removed', null],
  ] as const)('%s + %s needs %s', (status, action, event) => {
    expect(moderationEvent(status, action)).toBe(event);
  });

  it('only ever asks for transitions the machine allows', () => {
    for (const status of REVIEW_STATUSES) {
      for (const action of MODERATION_ACTIONS) {
        const event = moderationEvent(status, action);
        if (event !== null) {
          expect(reviewStatusMachine.transition(status, event)).toEqual({
            ok: true,
            value: moderationTarget(action),
          });
        }
      }
    }
  });
});
