import { describe, expect, it, vi } from 'vitest';
import { createSearchProvider, type PaletteSearchHit } from './search-provider';

const hits: PaletteSearchHit[] = [
  {
    id: 'c1',
    kind: 'customer',
    title: 'Asha Verma',
    subtitle: '+91 98765 43210',
    href: '/app/acme/customers/c1',
  },
];

describe('createSearchProvider', () => {
  it('maps hits to palette items that navigate and survive cmdk filtering', async () => {
    const navigate = vi.fn();
    const search = vi.fn().mockResolvedValue({ ok: true, data: hits });
    const provider = createSearchProvider({ id: 'search', heading: 'Results', search, navigate });
    const group = await provider('  asha ', new AbortController().signal);
    expect(search).toHaveBeenCalledWith('asha');
    expect(group?.items[0]).toMatchObject({
      id: 'customer:c1',
      label: 'Asha Verma',
      keywords: ['asha'],
    });
    group?.items[0]?.onSelect();
    expect(navigate).toHaveBeenCalledWith('/app/acme/customers/c1');
  });

  it('puts the kind before the subtitle when labelled', async () => {
    const provider = createSearchProvider({
      id: 'records',
      heading: 'Results',
      search: vi.fn().mockResolvedValue({ ok: true, data: hits }),
      navigate: vi.fn(),
      kindLabel: (kind) => (kind === 'customer' ? 'Customer' : ''),
    });
    const group = await provider('asha', new AbortController().signal);
    expect(group?.items[0]?.description).toBe('Customer · +91 98765 43210');
  });

  it('does not search for very short queries', async () => {
    const search = vi.fn();
    const provider = createSearchProvider({ id: 's', heading: 'R', search, navigate: vi.fn() });
    expect(await provider('a', new AbortController().signal)).toBeNull();
    expect(search).not.toHaveBeenCalled();
  });

  it('drops failures, empty results and answers to aborted queries', async () => {
    const failing = createSearchProvider({
      id: 's',
      heading: 'R',
      search: vi.fn().mockResolvedValue({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'x', fieldErrors: {} },
      }),
      navigate: vi.fn(),
    });
    expect(await failing('asha', new AbortController().signal)).toBeNull();
    const controller = new AbortController();
    const slow = createSearchProvider({
      id: 's',
      heading: 'R',
      search: vi.fn().mockImplementation(async () => {
        controller.abort();
        return { ok: true, data: hits };
      }),
      navigate: vi.fn(),
    });
    expect(await slow('asha', controller.signal)).toBeNull();
  });
});
