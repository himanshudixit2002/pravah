import { screenStateOf, type QueryLike } from './screen-state';

function query<T>(overrides: Partial<QueryLike<T>>): QueryLike<T> {
  return {
    status: 'success',
    data: undefined,
    error: null,
    isRefetching: false,
    refetch: () => Promise.resolve(),
    ...overrides,
  };
}

describe('screenStateOf', () => {
  it('shows "coming in this build" while the module is not wired', () => {
    expect(
      screenStateOf(query({ status: 'pending' }), 'Coming', {
        available: false,
        unavailableDescription: 'Soon',
      }),
    ).toEqual({ status: 'empty', title: 'Coming', description: 'Soon' });
  });

  it('maps pending, error and empty data', () => {
    expect(screenStateOf(query({ status: 'pending' }), 'Coming', {})).toEqual({ status: 'loading' });
    const failure = new Error('boom');
    expect(screenStateOf(query({ status: 'error', error: failure }), 'Coming', {})).toMatchObject({
      status: 'error',
      error: failure,
    });
    expect(
      screenStateOf(query({ data: [] as number[] }), 'Coming', {
        isEmpty: (items) => items.length === 0,
        empty: { title: 'Nothing yet' },
      }),
    ).toMatchObject({ status: 'empty', title: 'Nothing yet' });
    expect(
      screenStateOf(query({ data: [1] }), 'Coming', { isEmpty: (items) => items.length === 0 }),
    ).toEqual({ status: 'ready' });
  });

  it('keeps showing cached data when a background refetch fails', () => {
    expect(
      screenStateOf(query({ status: 'error', data: [1], error: new Error('offline') }), 'Coming', {}),
    ).toEqual({ status: 'ready' });
  });
});
