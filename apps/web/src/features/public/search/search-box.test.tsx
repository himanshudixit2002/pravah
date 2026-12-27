import { act, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notConnected, ready } from '../model/loaded';
import { type SuggestionView } from '../model/types';
import { renderPublic } from '../test-utils';
import { SearchBox } from './search-box';
import { SUGGEST_DELAY_MS } from './suggest-config';
import { useSuggestions, type SuggestionFetcher } from './use-suggestions';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const chaiPoint: SuggestionView = { kind: 'business', title: 'Chai Point', href: '/b/chai-point' };
const masalaChai: SuggestionView = { kind: 'product', title: 'Masala chai', href: '/b/chai-point/p/masala-chai' };

function fetcherReturning(items: readonly SuggestionView[]) {
  return vi.fn<SuggestionFetcher>(() => Promise.resolve(ready(items)));
}

describe('useSuggestions (debounce)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for typing to pause and then asks once, for the latest query', async () => {
    const fetcher = fetcherReturning([chaiPoint]);
    const { result, rerender } = renderHook(({ query }) => useSuggestions(query, { fetcher }), {
      initialProps: { query: 'ch' },
    });
    rerender({ query: 'cha' });
    act(() => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS - 50);
    });
    rerender({ query: 'chai' });
    act(() => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS - 1);
    });
    expect(fetcher).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe('chai');
    expect(result.current).toEqual({ status: 'ready', query: 'chai', items: [chaiPoint] });
  });

  it('aborts the request in flight when the query changes', async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn<SuggestionFetcher>((_query, signal) => {
      signals.push(signal);
      return new Promise(() => undefined);
    });
    const { rerender } = renderHook(({ query }) => useSuggestions(query, { fetcher }), {
      initialProps: { query: 'kur' },
    });
    await act(async () => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS);
      await Promise.resolve();
    });
    rerender({ query: 'kurta' });
    expect(signals[0]?.aborted).toBe(true);
  });

  it('never asks for queries shorter than two characters', () => {
    const fetcher = fetcherReturning([]);
    const { result } = renderHook(() => useSuggestions(' c ', { fetcher }));
    act(() => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS * 3);
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('answers a repeated query from memory without asking again', async () => {
    const fetcher = fetcherReturning([chaiPoint]);
    const { result, rerender } = renderHook(({ query }) => useSuggestions(query, { fetcher }), {
      initialProps: { query: 'chai' },
    });
    await act(async () => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS);
      await Promise.resolve();
    });
    rerender({ query: 'chai p' });
    rerender({ query: 'Chai' });
    expect(result.current.items).toEqual([chaiPoint]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reports a module that is not connected yet', async () => {
    const fetcher = vi.fn<SuggestionFetcher>(() => Promise.resolve(notConnected('marketplace')));
    const { result } = renderHook(() => useSuggestions('chai', { fetcher }));
    await act(async () => {
      vi.advanceTimersByTime(SUGGEST_DELAY_MS);
      await Promise.resolve();
    });
    expect(result.current).toEqual({ status: 'not-connected', query: 'chai', items: [] });
  });
});

describe('SearchBox', () => {
  beforeEach(() => {
    push.mockReset();
  });

  it('shows suggestions while typing and opens the chosen one with the keyboard', async () => {
    const user = userEvent.setup();
    const fetcher = fetcherReturning([chaiPoint, masalaChai]);
    renderPublic(<SearchBox fetcher={fetcher} />);
    const input = screen.getByRole('combobox', { name: 'Search businesses, products and offers' });
    await user.type(input, 'chai');
    expect(await screen.findByRole('option', { name: /Masala chai/ })).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('option', { name: /Masala chai/ })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(push).toHaveBeenCalledWith('/b/chai-point/p/masala-chai');
  });

  it('searches everything on Enter and reports the query', async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    renderPublic(<SearchBox fetcher={fetcherReturning([])} onSearch={onSearch} />);
    await user.type(screen.getByRole('combobox'), 'kurta{Enter}');
    expect(push).toHaveBeenCalledWith('/search?q=kurta');
    expect(onSearch).toHaveBeenCalledWith('kurta');
  });

  it('offers recent searches while the box is empty', async () => {
    const user = userEvent.setup();
    renderPublic(
      <SearchBox fetcher={fetcherReturning([])} recent={[{ query: 'samosa', searchedAt: '2026-10-25T10:00:00Z' }]} />,
    );
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('listbox', { name: 'Recent searches' })).toBeVisible();
    await user.click(screen.getByRole('option', { name: /samosa/ }));
    expect(push).toHaveBeenCalledWith('/search?q=samosa');
  });
});
