import { describe, expect, it } from 'vitest';
import { pageCountFor, readTableState, toUrlSearchParams, writeTableState } from './url-state';

describe('table URL state', () => {
  it('reads search, page and known filters, ignoring junk', () => {
    const params = new URLSearchParams('q=%20chai%20&page=3&status=paid&utm=x');
    expect(readTableState(params, ['status', 'branch'])).toEqual({
      q: 'chai',
      page: 3,
      cursor: null,
      filters: { status: 'paid' },
    });
    expect(readTableState(new URLSearchParams('cursor=abc'), []).cursor).toBe('abc');
    expect(readTableState(new URLSearchParams('page=-2'), []).page).toBe(1);
    expect(readTableState(new URLSearchParams('page=abc'), []).page).toBe(1);
  });

  it('resets to page 1 when the search or a filter changes and keeps the URL minimal', () => {
    expect(writeTableState('page=4&status=paid', { q: 'samosa' })).toBe('q=samosa&status=paid');
    expect(writeTableState('page=4&q=chai', { filters: { status: 'overdue' } })).toBe(
      'q=chai&status=overdue',
    );
    expect(writeTableState('status=paid', { filters: { status: null } })).toBe('');
  });

  it('changes the page without touching the filters', () => {
    expect(writeTableState('q=chai&status=paid', { page: 2 })).toBe('page=2&q=chai&status=paid');
    expect(writeTableState('page=2&q=chai', { page: 1 })).toBe('q=chai');
  });

  it('follows cursors and drops them when the search or a filter changes', () => {
    expect(writeTableState('q=chai', { cursor: 'c2' })).toBe('cursor=c2&q=chai');
    expect(writeTableState('cursor=c2&q=chai', { cursor: null })).toBe('q=chai');
    expect(writeTableState('cursor=c2&q=chai', { q: 'samosa' })).toBe('q=samosa');
    expect(writeTableState('cursor=c2&status=paid', { filters: { status: 'due' } })).toBe(
      'status=due',
    );
  });

  it("reads a page's searchParams record", () => {
    const params = toUrlSearchParams({ q: 'chai', status: ['paid', 'due'], empty: undefined });
    expect(params.toString()).toBe('q=chai&status=paid');
  });

  it('counts pages, never fewer than one', () => {
    expect(pageCountFor(0, 20)).toBe(1);
    expect(pageCountFor(41, 20)).toBe(3);
  });
});
