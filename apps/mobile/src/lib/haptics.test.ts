import { MemoryLogger } from '@pravah/kernel';
import { MockAnalytics } from './analytics';
import { HAPTIC_EVENTS, createAppHaptics } from './haptics';
import { bindAuthAutoRefresh, type AppStateSource } from './supabase';

describe('createAppHaptics', () => {
  it('plays the mapped feel and stays silent when disabled', () => {
    const trigger = jest.fn();
    const haptics = createAppHaptics(trigger);

    haptics.play('scanAccepted');
    haptics.setEnabled(false);
    haptics.play('scanRejected');

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith(HAPTIC_EVENTS.scanAccepted);
    expect(haptics.enabled).toBe(false);
  });
});

describe('MockAnalytics', () => {
  it('keeps the latest typed events in memory', () => {
    const analytics = new MockAnalytics(new MemoryLogger(), 2);
    analytics.track('mode_switched', { mode: 'business' });
    analytics.identify('u1');
    analytics.screen('wallet');

    expect(analytics.records).toEqual([
      { kind: 'identify', userId: 'u1' },
      { kind: 'screen', name: 'wallet' },
    ]);
  });
});

describe('bindAuthAutoRefresh', () => {
  it('refreshes tokens only while the app is in the foreground', () => {
    const auth = {
      startAutoRefresh: jest.fn(() => Promise.resolve()),
      stopAutoRefresh: jest.fn(() => Promise.resolve()),
    };
    let listener: ((state: 'active' | 'background') => void) | undefined;
    const appState: AppStateSource = {
      currentState: 'active',
      addEventListener: (_type, next) => {
        listener = next;
        return { remove: () => undefined };
      },
    };

    const unbind = bindAuthAutoRefresh(auth, appState);
    expect(auth.startAutoRefresh).toHaveBeenCalledTimes(1);
    listener?.('background');
    expect(auth.stopAutoRefresh).toHaveBeenCalledTimes(1);
    unbind();
    expect(auth.stopAutoRefresh).toHaveBeenCalledTimes(2);
  });
});
