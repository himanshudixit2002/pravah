import { describe, expect, it } from 'vitest';
import { budgetFor, routeFromEntry, violations, type Budget } from './bundle-budget';

const budgets: Budget[] = [
  { prefix: '/', maxKb: 200, kind: 'public' },
  { prefix: '/app', maxKb: 350, kind: 'dashboard' },
  { prefix: '/design', maxKb: 600, kind: 'internal' },
];

describe('bundle budgets', () => {
  it('turns Next.js entries into routes', () => {
    expect(routeFromEntry('/(dashboard)/app/[orgSlug]/page')).toBe('/app/[orgSlug]');
    expect(routeFromEntry('/(public)/page')).toBe('/');
    expect(routeFromEntry('/(public)/[...segments]/page')).toBe('/[...segments]');
  });

  it('applies the longest matching prefix, on whole segments', () => {
    expect(budgetFor('/app/[orgSlug]/[...section]', budgets)?.kind).toBe('dashboard');
    expect(budgetFor('/apps', budgets)?.kind).toBe('public');
    expect(budgetFor('/design', budgets)?.maxKb).toBe(600);
    expect(budgetFor('/', budgets)?.kind).toBe('public');
  });

  it('reports only routes over their budget', () => {
    const result = violations(
      [
        { route: '/', gzipBytes: 150_000 },
        { route: '/businesses', gzipBytes: 230_000 },
        { route: '/app/[orgSlug]', gzipBytes: 340_000 },
      ],
      budgets,
    );
    expect(result.map((violation) => violation.route)).toEqual(['/businesses']);
  });
});
