import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type SlugStatus } from '../lib/slug';
import { useSlugAvailability } from './use-slug-availability';

const DELAY = 40;

function deferred() {
  let resolve: (status: SlugStatus | null) => void = () => undefined;
  const promise = new Promise<SlugStatus | null>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useSlugAvailability', () => {
  it('waits for typing to pause, then checks only the latest slug once', async () => {
    const check = vi.fn(async () => 'available' as const);
    const { result, rerender } = renderHook(({ slug }) => useSlugAvailability(slug, check, DELAY), {
      initialProps: { slug: 'cha' },
    });
    expect(result.current).toBe('checking');
    rerender({ slug: 'chai' });
    rerender({ slug: 'chai-p' });
    rerender({ slug: 'chai-point' });
    expect(check).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current).toBe('available'));
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('chai-point');
  });

  it('explains format problems at once, without asking the server', async () => {
    const check = vi.fn(async () => 'available' as const);
    const { result, rerender } = renderHook(({ slug }) => useSlugAvailability(slug, check, DELAY), {
      initialProps: { slug: '' },
    });
    expect(result.current).toBe('idle');
    rerender({ slug: 'ab' });
    expect(result.current).toBe('invalid');
    rerender({ slug: 'admin' });
    expect(result.current).toBe('reserved');
    await new Promise((done) => setTimeout(done, DELAY * 2));
    expect(check).not.toHaveBeenCalled();
  });

  it('ignores an answer that arrives after the slug changed', async () => {
    const first = deferred();
    const check = vi
      .fn<(slug: string) => Promise<SlugStatus | null>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce('taken');
    const { result, rerender } = renderHook(({ slug }) => useSlugAvailability(slug, check, DELAY), {
      initialProps: { slug: 'chai-point' },
    });
    await waitFor(() => expect(check).toHaveBeenCalledWith('chai-point'));
    rerender({ slug: 'chai-corner' });
    first.resolve('available');
    await waitFor(() => expect(result.current).toBe('taken'));
    expect(check).toHaveBeenLastCalledWith('chai-corner');
  });

  it('reports "not checked" when the server could not answer', async () => {
    const check = vi.fn(async () => null);
    const { result } = renderHook(() => useSlugAvailability('chai-point', check, DELAY));
    await waitFor(() => expect(result.current).toBe('idle'));
  });
});
