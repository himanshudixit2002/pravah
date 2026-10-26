import {
  InMemoryRealtimeSource,
  SupabaseRealtimeSource,
  toRealtimeChange,
  type ChannelLike,
} from './realtime';

describe('toRealtimeChange', () => {
  it('maps postgres_changes payloads and drops malformed ones', () => {
    expect(
      toRealtimeChange({
        eventType: 'UPDATE',
        table: 'orders',
        new: { id: 'o1', status: 'shipped' },
        old: {},
      }),
    ).toEqual({
      event: 'UPDATE',
      table: 'orders',
      newRow: { id: 'o1', status: 'shipped' },
      oldRow: null,
    });
    expect(toRealtimeChange({ eventType: 'TRUNCATE', table: 'orders' })).toBeNull();
    expect(toRealtimeChange(null)).toBeNull();
  });
});

describe('InMemoryRealtimeSource', () => {
  it('delivers matching changes until unsubscribed', () => {
    const source = new InMemoryRealtimeSource();
    const onChange = jest.fn();
    const stop = source.subscribe({ table: 'claims', event: 'UPDATE' }, onChange);
    const change = {
      event: 'UPDATE' as const,
      table: 'claims',
      newRow: { id: 'c1' },
      oldRow: null,
    };

    source.emit(change);
    source.emit({ ...change, event: 'INSERT' });
    source.emit({ ...change, table: 'orders' });
    stop();
    source.emit(change);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(source.subscriberCount).toBe(0);
  });
});

describe('SupabaseRealtimeSource', () => {
  it('subscribes one channel per subscription with the filter and removes it on cleanup', () => {
    const calls: unknown[] = [];
    const captured: { deliver?: (payload: unknown) => void } = {};
    const channel: ChannelLike = {
      on: (_type, filter, callback) => {
        calls.push(filter);
        captured.deliver = callback;
        return channel;
      },
      subscribe: () => channel,
    };
    const removed: ChannelLike[] = [];
    const source = new SupabaseRealtimeSource({
      channel: () => channel,
      removeChannel: (value: ChannelLike) => {
        removed.push(value);
        return Promise.resolve('ok');
      },
    });
    const onChange = jest.fn();

    const stop = source.subscribe({ table: 'orders', filter: 'customer_id=eq.c1' }, onChange);
    captured.deliver?.({ eventType: 'INSERT', table: 'orders', new: { id: 'o1' }, old: {} });
    stop();

    expect(calls).toEqual([
      { event: '*', schema: 'public', table: 'orders', filter: 'customer_id=eq.c1' },
    ]);
    expect(onChange).toHaveBeenCalledWith({
      event: 'INSERT',
      table: 'orders',
      newRow: { id: 'o1' },
      oldRow: null,
    });
    expect(removed).toEqual([channel]);
  });
});
